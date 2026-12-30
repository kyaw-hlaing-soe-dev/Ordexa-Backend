import { orderCustomer } from '../../customers/index.js';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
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
import type { z } from 'zod';
export { manual } from '../dto/manual.dto.js';
import { manual } from '../dto/manual.dto.js';
import { withIdempotency } from '../../../common/idempotency.js';
import type {
  Prisma,
  BusinessMember,
  OrderStatus,
} from '../../../generated/prisma/client.js';
import {
  canTransition,
  permitsOrderAction,
} from '../policies/order-transition.policy.js';
import { move, moveAcrossWarehouses } from '../../inventory/index.js';
type Tx = Prisma.TransactionClient;
const labels = {
  NEW: 'Pending',
  CONFIRMED: 'Confirmed',
  PACKED: 'Processing',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
} as const;
import { allocateDiscount, type State } from './refunds.js';
const include = {
  images: { select: { id: true } },
  events: {
    orderBy: { version: 'asc' },
    select: {
      id: true,
      kind: true,
      createdAt: true,
      data: true,
      member: { select: { user: { select: { displayName: true } } } },
    },
  },

  items: true,
  history: {
    orderBy: { createdAt: 'asc' },
    include: { actor: { include: { user: true } } },
  },
} as const;
function present(o: Prisma.OrderGetPayload<{ include: typeof include }>) {
  const items = o.items.map((i) => ({
    id: i.id,
    productId: i.variantId ?? i.id,
    isCustom: i.variantId === null,
    productName: i.description,
    quantity: i.quantity,
    unitPrice: String(i.unitPrice),
    lineTotal: String(i.unitPrice * BigInt(i.quantity)),
  }));
  return {
    id: o.id,
    images: o.images,
    businessId: o.businessId,
    version: o.version,
    workflow: o.workflow,
    legacy: !o.creatorId,
    events: o.events.map(({ member, ...e }) => ({
      ...e,
      actor: member.user.displayName,
    })),
    customerName: o.buyerName ?? '—',
    phone: o.buyerPhone,
    orderNumber: o.number,
    createdAt: o.createdAt,
    deliveryAddress: o.deliveryAddress,
    notes: o.notes,
    source:
      o.commandKey?.startsWith('tg-draft:') ||
      o.commandKey?.startsWith('telegram:')
        ? 'Telegram Bot'
        : 'Manual',
    paymentMethod: o.paymentMethod,
    paymentStatus:
      o.collectionStatus === 'COLLECTED'
        ? 'Prepaid'
        : o.collectionStatus === 'REFUNDED'
          ? 'Refunded'
          : o.paymentMethod === 'Cash on Delivery'
            ? 'COD'
            : 'Unverified',
    orderStatus: labels[o.status],
    items,
    totalAmount: String(o.total),
    subtotal: String(o.total - o.deliveryFee + o.discount),
    discount: String(o.discount),
    deliveryFee: String(o.deliveryFee),
    history: o.history.map((h) => ({
      id: h.id,
      status: labels[h.status],
      note: '',
      actor: h.actor.user.displayName,
      timestamp: h.createdAt,
    })),
  };
}
export async function list(tx: Tx, businessId: string, creatorId?: string) {
  const rows = await tx.order.findMany({
    where: { businessId, creatorId },
    include,
    orderBy: { createdAt: 'desc' },
  });
  return rows.map((o) => {
    const r = present(o);
    if (creatorId)
      r.events = r.events.filter((e) => ['reject', 'submit'].includes(e.kind));
    return r;
  });
}

export async function getOrder(tx: Tx, businessId: string, id: string) {
  const order = await tx.order.findUnique({
    where: { businessId_id: { businessId, id } },
    include,
  });
  if (!order) throw new NotFoundException();
  return present(order);
}
export async function create(
  tx: Tx,
  m: BusinessMember,
  input: z.infer<typeof manual>,
  key: string,
) {
  const { businessId } = m;
  const commandKey = input.telegramDraftId
    ? 'tg-draft:' + m.id + ':' + input.telegramDraftId
    : m.id + ':' + key;
  const commandHash = createHash('sha256')
    .update(JSON.stringify(input))
    .digest('hex');
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${commandKey},0))::text`;
  const existing = await tx.order.findUnique({
    where: { businessId_commandKey: { businessId, commandKey } },
    include,
  });
  if (existing) {
    if (existing.commandHash !== commandHash) throw new ConflictException();
    return present(existing);
  }
  if (input.telegramImageIds?.length && !input.telegramDraftId)
    throw new ConflictException('Draft required');
  const businessProfile = await tx.businessProfile.findUnique({
    where: { businessId },
    select: { details: true },
  });
  const profileDetails =
    businessProfile?.details &&
    typeof businessProfile.details === 'object' &&
    !Array.isArray(businessProfile.details)
      ? (businessProfile.details as Record<string, unknown>)
      : {};
  const storedSettings = shopSettingsSchema.safeParse(profileDetails.settings);
  const settings = storedSettings.success
    ? storedSettings.data
    : defaultShopSettings;
  if (
    (input.paymentMethod === 'Cash on Delivery') !==
      (input.paymentStatus === 'COD') ||
    !input.deliveryAddress.trim() ||
    !settings.deliveryEnabled ||
    !settings.paymentMethods.includes(
      input.paymentMethod as (typeof settings.paymentMethods)[number],
    )
  )
    throw new BadRequestException();
  const quantities = new Map<string, number>();
  for (const i of input.items)
    quantities.set(
      i.productId,
      (quantities.get(i.productId) ?? 0) + i.quantity,
    );
  const variants = await tx.productVariant.findMany({
    where: { businessId, id: { in: [...quantities.keys()] } },
    include: { product: true },
  });
  if (variants.length !== quantities.size) throw new NotFoundException();
  if (input.telegramDraftId) {
    const prices = new Map(variants.map((v) => [v.id, String(v.price)]));
    if (
      input.items.some(
        (item) => item.reviewedPrice !== prices.get(item.productId),
      )
    )
      throw new ConflictException(
        'Catalogue price changed. Review the draft again.',
      );
  }
  const items = variants.map((v) => ({
    variantId: v.id,
    quantity: quantities.get(v.id)!,
    unitPrice: v.price,
    description: [v.product.name, v.label].filter(Boolean).join(' · '),
  }));
  const subtotal = items.reduce(
    (sum, i) => sum + i.unitPrice * BigInt(i.quantity),
    0n,
  );
  const total = subtotal - BigInt(input.discount) + BigInt(input.deliveryFee);
  if (
    total <= 0n ||
    BigInt(input.discount) > subtotal ||
    subtotal > BigInt(Number.MAX_SAFE_INTEGER) ||
    total > BigInt(Number.MAX_SAFE_INTEGER)
  )
    throw new BadRequestException();
  const customer = await orderCustomer(tx, businessId, input);
  const order = await tx.order.create({
    data: {
      businessId,
      commandKey,
      commandHash,
      number: orderNumber(configuredOrderPrefix(businessProfile?.details)),
      customerId: customer.id,
      total,
      paymentMethod: input.paymentMethod,
      creatorId: m.id,
      buyerName: input.customerName,
      buyerPhone: input.phone,
      workflow: {
        payment: 'due',
        discountShares: allocateDiscount({
          items,
          discount: BigInt(input.discount),
        }),
      },
      collectionStatus: 'OUTSTANDING',
      deliveryAddress: input.deliveryAddress,
      deliveryFee: BigInt(input.deliveryFee),
      discount: BigInt(input.discount),
      notes: input.notes,
      items: { create: items },
      history: { create: { memberId: m.id, status: 'NEW' } },
    },
    include,
  });
  if (input.telegramDraftId && input.telegramImageIds?.length) {
    const ids = input.telegramImageIds;
    const linked = await tx.telegramImage.updateMany({
      where: {
        businessId,
        draftId: input.telegramDraftId,
        draft: { memberId: m.id },
        id: { in: ids },
        bytes: { not: null },
      },
      data: { draftId: null, fileId: null, orderId: order.id },
    });
    if (linked.count !== ids.length)
      throw new ConflictException('Review the photos again');
    order.images = ids.map((id) => ({ id }));
  }
  if (input.telegramDraftId) {
    const consumed = await tx.telegramDraft.deleteMany({
      where: { businessId, memberId: m.id, id: input.telegramDraftId },
    });
    if (!consumed.count) throw new ConflictException('Draft unavailable');
  }
  return present(order);
}
export async function transition(
  tx: Tx,
  m: BusinessMember,
  id: string,
  next: OrderStatus,
  key: string,
  version?: number,
) {
  const { businessId } = m;
  return withIdempotency(
    tx,
    m,
    'order.transition',
    key,
    { orderId: id, status: next, version },
    async () => {
      const where = { businessId_id: { businessId, id } };
      const order = await tx.order.findUnique({ where, include });
      if (!order) throw new NotFoundException();
      if (version !== undefined && version !== order.version)
        throw new ConflictException();
      if (order.status === next) return present(order);
      if (!canTransition(order.status, next)) throw new ConflictException();
      const state = order.workflow as State;
      if (
        !order.creatorId ||
        !permitsOrderAction(next, order.paymentMethod, state)
      )
        throw new ConflictException();
      if (next === 'DELIVERED') state.shipping = 'delivered';
      state.waiting = false;
      const result = await tx.order.updateMany({
        where: { businessId, id, version: order.version, status: order.status },
        data: {
          status: next,
          workflow: state,
          version: { increment: 1 },
          deliveredAt: next === 'DELIVERED' ? new Date() : null,
        },
      });
      if (!result.count) throw new ConflictException();

      if (next === 'CONFIRMED') {
        for (const item of order.items.sort((a, b) =>
          (a.variantId ?? a.id).localeCompare(b.variantId ?? b.id),
        )) {
          if (!item.variantId) continue;
          const remaining =
            item.quantity - (state.excluded?.[item.variantId] ?? 0);
          if (!remaining) continue;
          await moveAcrossWarehouses(
            tx,
            businessId,
            m.id,
            item.variantId,
            remaining,
            'Order confirmed',
            id,
          );
        }
      } else if (next === 'CANCELLED' && order.status !== 'NEW') {
        const deductions = await tx.stockMovement.findMany({
          where: {
            businessId,
            orderId: id,
            reason: 'Order confirmed',
            delta: { lt: 0 },
            reversalOfId: null,
          },
          orderBy: [
            { variantId: 'asc' },
            { warehouseId: 'asc' },
            { id: 'asc' },
          ],
        });
        if (!deductions.length) throw new ConflictException();
        for (const deduction of deductions) {
          await move(
            tx,
            businessId,
            m.id,
            deduction.variantId,
            -deduction.delta,
            'Order cancelled',
            id,
            deduction.warehouseId,
            deduction.id,
          );
        }
      }

      await tx.orderStatusHistory.create({
        data: { businessId, orderId: id, memberId: m.id, status: next },
      });
      return present(await tx.order.findUniqueOrThrow({ where, include }));
    },
  );
}
