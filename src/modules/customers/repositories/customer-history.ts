import { ConflictException } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client.js';
import { z } from 'zod';
type Tx = Prisma.TransactionClient;
export const historySchema = z.object({
  count: z.int(),
  unknown: z.int(),
  gross: z.string(),
  net: z.string(),
  paid: z.string(),
  digital: z.string(),
  cod: z.string(),
  refunds: z.string(),
  deliveryRefunds: z.string(),
  due: z.string(),
  rows: z.array(
    z.object({
      id: z.uuid(),
      number: z.string(),
      version: z.int(),
      status: z.string(),
      createdAt: z.string(),
      amount: z.string(),
      missing: z.boolean(),
      name: z.string().nullable(),
    }),
  ),
});
// Keep money in PostgreSQL numeric values until serializing exact MMK strings.
export async function customerHistory(
  tx: Tx,
  businessId: string,
  customerId: string,
  page = 1,
  orderId?: string,
) {
  const [result] = await tx.$queryRaw<{ summary: unknown }[]>`
 WITH purchases AS (
 SELECT o.id,o.version,o.number,o.status,o.buyer_name,o.buyer_phone,o.created_at,o.total,o.payment_method,
 (o.status='DELIVERED' AND o.delivered_at IS NOT NULL) AS delivered,
 o.creator_id IS NULL OR (o.status='DELIVERED' AND o.delivered_at IS NULL) AS unknown,
 COALESCE((o.workflow->>'refunded')::numeric,0) AS refunded,
 EXISTS(SELECT 1 FROM order_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.kind IN ('verify','collect','settle')) AS received
 FROM orders o WHERE business_id=${businessId}::uuid AND customer_id=${customerId}::uuid AND (${orderId ?? null}::uuid IS NULL OR o.id=${orderId ?? null}::uuid)
 ), details AS (
 SELECT id,number,version,status,created_at AS "createdAt",total::text AS amount,buyer_name AS name,
 (buyer_name IS NULL OR buyer_phone IS NULL) AS missing
 FROM purchases ORDER BY created_at DESC,id DESC LIMIT 20 OFFSET ${(page - 1) * 20}::int
 )
 SELECT jsonb_build_object(
 'count',count(*),'unknown',count(*) FILTER(WHERE unknown),
 'gross',COALESCE(sum(total) FILTER(WHERE delivered),0)::text,
 'deliveryRefunds',COALESCE(sum(refunded) FILTER(WHERE delivered),0)::text,
 'net',COALESCE(sum(total-refunded) FILTER(WHERE delivered),0)::text,
 'digital',COALESCE(sum(total) FILTER(WHERE received AND payment_method<>'Cash on Delivery'),0)::text,
 'cod',COALESCE(sum(total) FILTER(WHERE received AND payment_method='Cash on Delivery'),0)::text,
 'paid',(COALESCE(sum(total) FILTER(WHERE received),0)-COALESCE(sum(refunded),0))::text,
 'refunds',COALESCE(sum(refunded),0)::text,
 'due',COALESCE(sum(total) FILTER(WHERE delivered AND NOT received AND NOT unknown),0)::text,
 'rows',coalesce((SELECT jsonb_agg(details ORDER BY "createdAt" DESC,id DESC) FROM details),'[]')
 ) AS summary FROM purchases`;
  return historySchema.parse(result.summary);
}

export async function lockHistory(tx: Tx, businessId: string, ids: string[]) {
  return tx.$queryRaw<
    { id: string; version: number; customer_id: string }[]
  >`SELECT id,version,customer_id FROM orders WHERE business_id=${businessId}::uuid AND customer_id IN (${ids[0]}::uuid,${ids[1]}::uuid) ORDER BY id FOR UPDATE`;
}
export async function reassignOrders(
  tx: Tx,
  businessId: string,
  from: string,
  to: string,
  ids: string[],
) {
  const result = await tx.order.updateMany({
    where: { businessId, customerId: from, id: { in: ids } },
    data: { customerId: to },
  });
  if (result.count !== ids.length) throw new ConflictException();
}
