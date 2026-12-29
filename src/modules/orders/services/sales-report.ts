import { z } from 'zod';
import type { Prisma } from '../../../generated/prisma/client.js';
export const salesQuery = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10000000).optional(),
});
export const reportFilter = salesQuery.refine(
  (q) =>
    q.from <= q.to &&
    q.from >= '1900-01-01' &&
    Date.parse(q.to) - Date.parse(q.from) <= 366 * 86400000,
);
const money = z.string();
export const reportSchema = z.object({
  generated: z.string(),
  sales: money,
  fees: money,
  orders: z.int(),
  average: money.nullable(),
  digital: money,
  cod: money,
  refunds: money,
  customerDue: money,
  courierDue: money,
  unknown: z.int(),
  daily: z.array(
    z.object({ date: z.string(), sales: money, orders: z.int().nonnegative() }),
  ),
  products: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      units: z.int(),
      sales: money,
    }),
  ),
  count: z.int(),
  rows: z.array(
    z.object({
      id: z.string(),
      orderId: z.string(),
      number: z.string(),
      at: z.string(),
      kind: z.enum(['sale', 'verify', 'collect', 'settle', 'refund']),
      method: z.string(),
      amount: money,
    }),
  ),
});
// One statement keeps totals, rows and balances on the same database snapshot.
// Delivery figures reflect all completed refunds. Cash movements use their event dates.
export async function salesReport(
  tx: Prisma.TransactionClient,
  businessId: string,
  q: z.infer<typeof salesQuery>,
  all = false,
) {
  const start = new Date(q.from + 'T00:00:00+06:30');
  const end = new Date(Date.parse(q.to + 'T00:00:00+06:30') + 86400000);
  const [row] = await tx.$queryRaw<{ report: unknown }[]>`
WITH shop AS (
 SELECT id,number,payment_method,total,discount,delivery_fee,workflow,delivered_at,status,creator_id
 FROM orders WHERE business_id=${businessId}::uuid AND created_at<${end}
 AND position(lower(${q.search ?? ''}) in lower(number))>0
), delivered AS (
 SELECT *, total-COALESCE((workflow->>'refunded')::bigint,0) AS net,
 CASE WHEN workflow->>'feeReturned'='true' THEN 0 ELSE delivery_fee END AS fee
 FROM shop WHERE status='DELIVERED' AND delivered_at>=${start} AND delivered_at<${end}
), events AS (
 SELECT e.id,e.kind,e.order_id,e.created_at,s.number,s.payment_method,
 CASE WHEN e.kind='refund' THEN (e.data->'quote'->>'amount')::bigint ELSE s.total END AS amount
 FROM order_events e JOIN shop s ON e.order_id=s.id
 WHERE e.business_id=${businessId}::uuid AND e.created_at<${end}
 AND e.kind IN ('verify','collect','settle','refund')
), ledger AS (
 SELECT id,id AS order_id,delivered_at AS moment,'sale' AS kind,net AS amount,number,payment_method FROM delivered
 UNION ALL SELECT id,order_id,created_at,kind,amount,number,payment_method FROM events WHERE created_at>=${start}
), balances AS (
 SELECT s.id,s.total,s.creator_id,
 bool_or(e.kind='collect') AS collected,bool_or(e.kind='settle') AS settled,bool_or(e.kind='verify') AS verified
 FROM shop s LEFT JOIN events e ON s.id=e.order_id
 WHERE s.status='DELIVERED' AND s.delivered_at<${end}
 GROUP BY s.id,s.total,s.creator_id
), lines AS (
 SELECT i.variant_id,i.description,i.quantity,
 COALESCE((d.workflow->'units'->>i.variant_id::text)::int,0) AS returned,
 i.unit_price::numeric*i.quantity-COALESCE((d.workflow->'discountShares'->>i.variant_id::text)::numeric,0) AS gross
 FROM order_items i JOIN delivered d ON d.id=i.order_id WHERE i.business_id=${businessId}::uuid
 AND (d.workflow ? 'discountShares' OR d.discount=0)
), products AS (
 SELECT variant_id AS id,max(description) AS name,sum(quantity-returned) AS units,
 sum(gross-div(gross*returned,quantity)) AS revenue FROM lines
 GROUP BY variant_id HAVING sum(quantity-returned)>0
 ORDER BY units DESC,revenue DESC,id LIMIT 10
), days AS (
 SELECT to_char(delivered_at AT TIME ZONE 'Asia/Yangon','YYYY-MM-DD') AS day,sum(net) AS sales,count(*) AS orders
 FROM delivered GROUP BY 1
), details AS (
 SELECT l.id,l.order_id AS "orderId",l.number,l.moment AS "at",l.kind,l.payment_method AS method,l.amount::text AS amount
 FROM ledger l
 ORDER BY l.moment DESC,l.id DESC LIMIT ${all ? null : 25}::int OFFSET ${all ? 0 : ((q.page ?? 1) - 1) * 25}::int
)
SELECT jsonb_build_object(
 'generated',statement_timestamp(),
 'sales',(SELECT COALESCE(sum(net),0)::text FROM delivered),
 'fees',(SELECT COALESCE(sum(fee),0)::text FROM delivered),
 'orders',(SELECT count(*) FROM delivered),
 'average',(SELECT round(avg(net))::text FROM delivered),
 'digital',COALESCE(sum(amount) FILTER(WHERE kind='verify'),0)::text,
 'cod',COALESCE(sum(amount) FILTER(WHERE kind='settle'),0)::text,
 'refunds',COALESCE(sum(amount) FILTER(WHERE kind='refund'),0)::text,
 'customerDue',(SELECT COALESCE(sum(total),0)::text FROM balances WHERE creator_id IS NOT NULL AND NOT coalesce(collected OR verified OR settled,false)),
 'courierDue',(SELECT COALESCE(sum(total),0)::text FROM balances WHERE collected AND NOT settled),
 'unknown',(SELECT count(*) FROM shop WHERE creator_id IS NULL OR (status='DELIVERED' AND delivered_at IS NULL)),
 'daily',coalesce((SELECT jsonb_agg(jsonb_build_object('date',day,'sales',sales::text,'orders',orders) ORDER BY day) FROM days),'[]'),
 'products',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'units',units,'sales',revenue::text) ORDER BY units DESC,revenue DESC,id) FROM products),'[]'),
 'count',count(*),'rows',coalesce((SELECT jsonb_agg(details ORDER BY "at" DESC,id DESC) FROM details),'[]')
 ) AS report FROM ledger`;
  return reportSchema.parse(row.report);
}
