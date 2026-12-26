import type { Prisma } from '../../generated/prisma/client.js';

export async function orderSummary(
  tx: Prisma.TransactionClient,
  businessId: string,
  start: Date,
  now: Date,
  staff: boolean,
) {
  const orders = await tx.order.count({
    where: { businessId, createdAt: { gte: start, lte: now } },
  });
  if (staff) return { orders, sales: null };
  const [result] = await tx.$queryRaw<{ sales: string }[]>`
 SELECT COALESCE(SUM(total - COALESCE((workflow->>'refunded')::bigint,0)),0)::text AS sales FROM orders
 WHERE business_id=${businessId}::uuid AND status='DELIVERED'
 AND delivered_at BETWEEN ${start} AND ${now}`;
  return { orders, sales: result.sales };
}

export async function attention(
  tx: Prisma.TransactionClient,
  businessId: string,
) {
  const [counts] = await tx.$queryRaw<
    { confirm: number; ship: number; payment: number }[]
  >`
 SELECT COUNT(*) FILTER(WHERE status='NEW')::int AS confirm,
 COUNT(*) FILTER(WHERE status IN ('CONFIRMED','PACKED'))::int AS ship,
 COUNT(*) FILTER(WHERE collection_status='OUTSTANDING' AND workflow->>'payment' IS DISTINCT FROM 'courier')::int AS payment
 FROM orders WHERE business_id=${businessId}::uuid AND status<>'CANCELLED'
 AND (status IN ('NEW','CONFIRMED','PACKED') OR collection_status='OUTSTANDING')`;
  return (['confirm', 'ship', 'payment'] as const).map((key) => ({
    key,
    count: counts[key],
  }));
}

const visibleStatuses = {
  NEW: 'new',
  CONFIRMED: 'confirmed',
  PACKED: 'packed',
  DELIVERED: 'delivered',
} as const;
export async function recentOrders(
  tx: Prisma.TransactionClient,
  businessId: string,
  staff: boolean,
) {
  const rows = await tx.order.findMany({
    where: { businessId, status: { not: 'CANCELLED' } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 5,
    select: {
      number: true,
      status: true,
      total: !staff,
      customer: staff ? false : { select: { name: true } },
    },
  });
  return rows.map((r) => {
    if (r.status === 'CANCELLED') throw new Error('Unexpected order status');
    return {
      id: r.number,
      customer: staff ? null : r.customer.name,
      amount: staff ? null : r.total.toString(),
      status: visibleStatuses[r.status],
    };
  });
}
