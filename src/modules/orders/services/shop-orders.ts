import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { z } from 'zod';
export { manual } from '../dto/manual.dto.js';
import { manual } from '../dto/manual.dto.js';
import { withIdempotency } from '../../../common/idempotency.js';
import type {
  Prisma,
  BusinessMember,
  OrderStatus,
} from '../../../generated/prisma/client.js';
import { canTransition } from '../policies/order-transition.policy.js';
import { move, moveAcrossWarehouses } from '../../inventory/index.js';
type Tx = Prisma.TransactionClient;
const labels = {
  NEW: 'Pending',
  CONFIRMED: 'Confirmed',
  PACKED: 'Processing',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
} as const;
const include = {
  customer: true,
  items: true,
  history: {
    orderBy: { createdAt: 'asc' },
    include: { actor: { include: { user: true } } },
  },
} as const;
function present(o: Prisma.OrderGetPayload<{ include: typeof include }>) {
  const items = o.items.map((i) => ({
    id: i.id,
    productId: i.variantId,
    productName: i.description,
    quantity: i.quantity,
    unitPrice: String(i.unitPrice),
    lineTotal: String(i.unitPrice * BigInt(i.quantity)),
  }));
  return {
    id: o.id,
    businessId: o.businessId,
    customerName: o.customer.name,
    phone: o.customer.phone,
    orderNumber: o.number,
    createdAt: o.createdAt,
    deliveryAddress: o.deliveryAddress,
    notes: o.notes,
    source: 'Manual',
    paymentMethod: o.paymentMethod,
    paymentStatus:
      o.collectionStatus === 'COLLECTED'
        ? 'Prepaid'
        : o.collectionStatus === 'REFUNDED'
          ? 'Refunded'
          : 'COD',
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
export async function list(tx: Tx, businessId: string) {
  const rows = await tx.order.findMany({
    where: { businessId },
    include,
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(present);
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
  const commandKey = m.id + ':' + key;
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
    BigInt(input.discount) > subtotal ||
    subtotal > BigInt(Number.MAX_SAFE_INTEGER) ||
    total > BigInt(Number.MAX_SAFE_INTEGER)
  )
    throw new BadRequestException();
  const customer = await tx.customer.upsert({
    where: { businessId_phone: { businessId, phone: input.phone } },
    create: {
      businessId,
      name: input.customerName,
      phone: input.phone,
      address: input.deliveryAddress,
    },
    update: {},
  });
  const order = await tx.order.create({
    data: {
      businessId,
      commandKey,
      commandHash,
      number: randomUUID().slice(0, 12),
      customerId: customer.id,
      total,
      paymentMethod: input.paymentMethod,
      collectionStatus:
        input.paymentStatus === 'Prepaid' ? 'COLLECTED' : 'OUTSTANDING',
      deliveryAddress: input.deliveryAddress,
      deliveryFee: BigInt(input.deliveryFee),
      discount: BigInt(input.discount),
      notes: input.notes,
      items: { create: items },
      history: { create: { memberId: m.id, status: 'NEW' } },
    },
    include,
  });
  return present(order);
}
export async function transition(
  tx: Tx,
  m: BusinessMember,
  id: string,
  next: OrderStatus,
  key: string,
) {
  const { businessId } = m;
  return withIdempotency(
    tx,
    m,
    'order.transition',
    key,
    { orderId: id, status: next },
    async () => {
      const where = { businessId_id: { businessId, id } };
      const order = await tx.order.findUnique({ where, include });
      if (!order) throw new NotFoundException();
      if (order.status === next) return present(order);
      if (!canTransition(order.status, next)) throw new ConflictException();
      const result = await tx.order.updateMany({
        where: { businessId, id, status: order.status },
        data: {
          status: next,
          deliveredAt: next === 'DELIVERED' ? new Date() : null,
        },
      });
      if (!result.count) throw new ConflictException();

      if (next === 'CONFIRMED') {
        for (const item of order.items.sort((a, b) =>
          a.variantId.localeCompare(b.variantId),
        )) {
          await moveAcrossWarehouses(
            tx,
            businessId,
            m.id,
            item.variantId,
            item.quantity,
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
