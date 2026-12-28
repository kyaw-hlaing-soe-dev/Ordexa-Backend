import { orderCustomer } from '../../customers/index.js';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  configuredOrderPrefix,
  orderNumber,
} from '../../../common/order-number.js';
import {
  defaultShopSettings,
  shopSettingsSchema,
} from '../../../common/shop-settings.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import { moveAcrossWarehouses } from '../../inventory/index.js';
import type {
  CreateConfirmedOrderIntakeInput,
  CreateConfirmedOrderIntakeResult,
  OrderIntakePort,
} from '../contracts/order-intake.port.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9._:-]{8,128}$/;

/**
 * Orders-owned implementation of the social/Telegram intake port.
 *
 * One transaction creates the CONFIRMED order, its status history/immutable
 * event, and the Inventory stock deduction. Retries with the same receipt-derived
 * idempotency key return the original order without deducting stock again.
 *
 * StockMovement/OrderStatusHistory/OrderEvent require a BusinessMember FK, so
 * intake attributes the system action to an active OWNER (or MANAGER) of the
 * shop. Provenance is recorded in Order.workflow and OrderEvent.data; no
 * customer message text is stored or logged.
 */
@Injectable()
export class OrderIntakeAdapter implements OrderIntakePort {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  createConfirmedOrder(
    input: CreateConfirmedOrderIntakeInput,
    tx?: Prisma.TransactionClient,
  ): Promise<CreateConfirmedOrderIntakeResult> {
    if (tx) return this.create(input, tx);
    return this.db.$transaction((transaction) =>
      this.create(input, transaction),
    );
  }

  private async create(
    input: CreateConfirmedOrderIntakeInput,
    tx: Prisma.TransactionClient,
  ): Promise<CreateConfirmedOrderIntakeResult> {
    if (!UUID.test(input.businessId) || !KEY.test(input.idempotencyKey))
      throw new BadRequestException();
    const commandKey = input.idempotencyKey;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.businessId + ':' + commandKey}, 0))::text`;

    const existing = await tx.order.findUnique({
      where: {
        businessId_commandKey: { businessId: input.businessId, commandKey },
      },
      select: { id: true },
    });
    if (existing)
      return { orderId: existing.id, status: 'CONFIRMED', duplicate: true };

    const actor = await tx.businessMember.findFirst({
      where: {
        businessId: input.businessId,
        status: 'ACTIVE',
        ...(input.memberId
          ? { id: input.memberId }
          : { role: { in: ['OWNER', 'MANAGER'] as ('OWNER' | 'MANAGER')[] } }),
        user: { status: 'ACTIVE' },
        business: { status: 'ACTIVE' },
      },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
      select: { id: true },
    });
    if (!actor)
      throw new ServiceUnavailableException(
        'Telegram intake requires an active shop owner member.',
      );

    const byId = new Map<string, number>();
    const bySku = new Map<string, number>();
    for (const item of input.items) {
      if (item.isCustom) {
        if (
          item.variantId ||
          !item.description.trim() ||
          item.description.length > 120 ||
          !/^[1-9][0-9]{0,11}$/.test(item.unitPriceMmk ?? '') ||
          !Number.isSafeInteger(item.quantity) ||
          item.quantity < 1 ||
          item.quantity > 10000
        )
          throw new BadRequestException('INVALID_CUSTOM_ITEM');
        continue;
      }
      if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0)
        throw new BadRequestException('INVALID_QUANTITY');
      if (item.variantId) {
        if (!UUID.test(item.variantId))
          throw new BadRequestException('UNKNOWN_PRODUCT_VARIANT');
        byId.set(
          item.variantId,
          (byId.get(item.variantId) ?? 0) + item.quantity,
        );
      } else if (item.sku?.trim()) {
        const sku = item.sku.trim().toLowerCase();
        bySku.set(sku, (bySku.get(sku) ?? 0) + item.quantity);
      } else {
        throw new BadRequestException('UNSUPPORTED_CUSTOM_ITEM');
      }
    }
    if (!input.items.length || input.items.length > 10)
      throw new BadRequestException('NO_ITEMS_PARSED');

    const variants = await tx.productVariant.findMany({
      where: {
        businessId: input.businessId,
        OR: [
          ...(byId.size ? [{ id: { in: [...byId.keys()] } }] : []),
          ...[...bySku.keys()].map((sku) => ({
            sku: { equals: sku, mode: 'insensitive' as const },
          })),
        ],
      },
      select: {
        id: true,
        sku: true,
        price: true,
        label: true,
        product: { select: { name: true } },
      },
    });
    const variantsById = new Map(variants.map((v) => [v.id, v]));
    if (byId.size && [...byId.keys()].some((id) => !variantsById.has(id)))
      throw new BadRequestException('UNKNOWN_PRODUCT_VARIANT');

    const requested = new Map<string, number>(byId);
    for (const [sku, quantity] of bySku) {
      const match = variants.find((v) => v.sku.toLowerCase() === sku);
      if (!match) throw new BadRequestException('UNKNOWN_PRODUCT_VARIANT');
      requested.set(match.id, (requested.get(match.id) ?? 0) + quantity);
    }

    for (const item of input.items) {
      if (item.isCustom) continue;
      const variant = item.variantId
        ? variantsById.get(item.variantId)
        : variants.find(
            (v) => v.sku.toLowerCase() === item.sku?.trim().toLowerCase(),
          );
      if (
        item.unitPriceMmk !== undefined &&
        variant?.price.toString() !== item.unitPriceMmk
      )
        throw new ConflictException('PRICE_CHANGED');
    }
    const variantIds = [...requested.keys()].sort();
    const items: {
      variantId: string | null;
      quantity: number;
      unitPrice: bigint;
      description: string;
    }[] = variantIds.map((id) => {
      const v = variantsById.get(id)!;
      return {
        variantId: v.id,
        quantity: requested.get(v.id)!,
        unitPrice: v.price,
        description: [v.product.name, v.label].filter(Boolean).join(' / '),
      };
    });
    items.push(
      ...input.items
        .filter((i) => i.isCustom)
        .map((i) => ({
          variantId: null,
          quantity: i.quantity,
          unitPrice: BigInt(i.unitPriceMmk!),
          description: i.description,
        })),
    );
    const subtotal = items.reduce(
      (sum, i) => sum + i.unitPrice * BigInt(i.quantity),
      0n,
    );
    if (
      subtotal <= 0n ||
      subtotal > BigInt(Number.MAX_SAFE_INTEGER) ||
      !input.customer.name.trim() ||
      !input.customer.phone.trim()
    )
      throw new BadRequestException();

    const commandHash = createHash('sha256')
      .update(
        JSON.stringify({
          customer: input.customer,
          items: items.map((i) => ({
            variantId: i.variantId,
            quantity: i.quantity,
            unitPrice: i.unitPrice.toString(),
          })),
          source: input.source,
        }),
      )
      .digest('hex');

    // This channel has no seller-selected profile ID. Do not infer identity
    // from a shared phone. Receipt replay was handled before any writes.
    const customer = await orderCustomer(tx, input.businessId, {
      customerId: null,
      customerName: input.customer.name,
      phone: input.customer.phone,
      deliveryAddress: input.customer.deliveryAddress,
    });

    const businessProfile = await tx.businessProfile.findUnique({
      where: { businessId: input.businessId },
      select: { details: true },
    });
    const profileDetails =
      businessProfile?.details &&
      typeof businessProfile.details === 'object' &&
      !Array.isArray(businessProfile.details)
        ? (businessProfile.details as Record<string, unknown>)
        : {};
    const storedSettings = shopSettingsSchema.safeParse(
      profileDetails.settings,
    );
    const settings = storedSettings.success
      ? storedSettings.data
      : defaultShopSettings;
    if (
      !settings.deliveryEnabled ||
      !settings.paymentMethods.includes('Cash on Delivery')
    )
      throw new BadRequestException('Shop settings do not allow this order');
    const order = await tx.order.create({
      data: {
        businessId: input.businessId,
        commandKey,
        commandHash,
        number: orderNumber(configuredOrderPrefix(businessProfile?.details)),
        customerId: customer.id,
        creatorId: actor.id,
        buyerName: input.customer.name,
        buyerPhone: input.customer.phone,
        status: 'CONFIRMED',
        version: 1,
        workflow: {
          payment: 'due',
          source: 'TELEGRAM',
          ...(input.telegramUpdateId
            ? { telegramUpdateId: input.telegramUpdateId }
            : {}),
        },
        collectionStatus: 'OUTSTANDING',
        paymentMethod: 'Cash on Delivery',
        deliveryAddress: input.customer.deliveryAddress,
        deliveryFee: 0n,
        discount: 0n,
        notes: input.notes,
        total: subtotal,
        items: { create: items },
        history: {
          create: { memberId: actor.id, status: 'CONFIRMED' },
        },
        events: {
          create: {
            memberId: actor.id,
            version: 1,
            kind: 'telegram_confirmed',
            data: {
              source: 'TELEGRAM',
              telegramUpdateId: input.telegramUpdateId ?? null,
            } as Prisma.InputJsonObject,
          },
        },
      },
      select: { id: true },
    });

    for (const variantId of variantIds) {
      await moveAcrossWarehouses(
        tx,
        input.businessId,
        actor.id,
        variantId,
        requested.get(variantId)!,
        'Order confirmed',
        order.id,
      );
    }

    return { orderId: order.id, status: 'CONFIRMED', duplicate: false };
  }
}
