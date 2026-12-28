import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import jpeg from 'jpeg-js';
import type {
  BusinessMember,
  Prisma,
} from '../../../generated/prisma/client.js';
import { withIdempotency } from '../../../common/idempotency.js';
import { move } from '../../inventory/index.js';
import type { Action } from '../dto/workflow.js';
import { lineKey, quote, type State } from './refunds.js';
type Tx = Prisma.TransactionClient;
function check(condition: unknown): asserts condition {
  if (!condition) throw new ConflictException();
}
function screenshot(image: string) {
  try {
    const { data, width, height } = jpeg.decode(Buffer.from(image, 'base64'), {
      maxResolutionInMP: 2,
      maxMemoryUsageInMB: 32,
      tolerantDecoding: false,
    });
    return new Uint8Array(jpeg.encode({ data, width, height }, 90).data);
  } catch {
    throw new BadRequestException('Invalid JPEG');
  }
}
export async function runWorkflow(
  tx: Tx,
  m: BusinessMember,
  id: string,
  a: Action,
  key: string,
) {
  const { businessId } = m;
  if (m.role === 'STAFF' && a.action !== 'submit')
    throw new ForbiddenException();
  return withIdempotency(tx, m, 'order.workflow', key, { id, a }, async () => {
    const where = { businessId_id: { businessId, id } };
    const o = await tx.order.findUnique({
      where,
      include: { items: { orderBy: { variantId: 'asc' } } },
    });
    if (!o || (m.role === 'STAFF' && o.creatorId !== m.id))
      throw new NotFoundException();
    check(o.creatorId && o.version === a.version);
    const s = o.workflow as State;
    let { status, collectionStatus } = o;
    const cod = o.paymentMethod === 'Cash on Delivery';
    let evidence: Uint8Array<ArrayBuffer> | undefined;
    let reference: string | undefined;
    const data: Record<string, unknown> = { ...a };
    delete data.image;
    if (a.action === 'settle' || a.action === 'collect') {
      data.amount = Number(o.total);
      data.courier = s.courier;
      data.courierKey = s.courierKey;
    }
    if (a.action === 'dispatch') data.deliveryFee = Number(o.deliveryFee);
    const version = o.version + 1;
    switch (a.action) {
      case 'submit': {
        check(
          !cod &&
            status === 'NEW' &&
            ['due', 'rejected'].includes(s.payment) &&
            BigInt(a.amount) === o.total,
        );
        const ref = o.paymentMethod + ':' + a.reference.toUpperCase();
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${businessId + ref},0))::text`;
        check(
          !(await tx.orderEvent.findFirst({
            where: { businessId, reference: ref },
          })),
        );
        check(
          !(await tx.order.findFirst({
            where: {
              businessId,
              workflow: { path: ['activeReference'], equals: ref },
            },
          })),
        );
        s.activeReference = ref;
        evidence = screenshot(a.image);
        s.payment = 'review';
        break;
      }
      case 'verify': {
        check(
          status === 'NEW' &&
            s.payment === 'review' &&
            BigInt(a.amount) === o.total,
        );
        const proof = await tx.orderEvent.findFirstOrThrow({
          where: { businessId, orderId: id, kind: 'submit' },
          orderBy: { version: 'desc' },
        });
        reference =
          o.paymentMethod +
          ':' +
          (proof.data as { reference: string }).reference.toUpperCase();
        delete s.activeReference;
        s.payment = 'paid';
        collectionStatus = 'COLLECTED';
        break;
      }
      case 'reject':
        check(s.payment === 'review');
        delete s.activeReference;
        s.payment = 'rejected';
        break;
      case 'wait':
        check(
          status === 'NEW' && s.payment === 'paid' && !s.pending && !s.waiting,
        );
        s.waiting = true;
        break;
      case 'dispatch':
        check(status === 'PACKED' && (!s.shipping || s.shipping === 'failed'));
        s.shipping = 'sent';
        s.courier = a.courier;
        s.courierKey = a.courier
          .normalize('NFKC')
          .replace(/\s+/g, ' ')
          .toLowerCase();
        data.courierKey = s.courierKey;
        s.tracking = a.tracking;
        break;
      case 'fail':
        check(s.shipping === 'sent');
        s.shipping = 'failed';
        break;
      case 'return':
        check(s.shipping === 'failed');
        s.shipping = 'returning';
        break;
      case 'receive':
        check(s.shipping === 'returning');
        s.shipping = 'received';
        break;
      case 'inspect': {
        check(s.shipping === 'received');
        check(
          Object.keys(a.sellable).length === o.items.length &&
            Object.keys(a.damaged).length === o.items.length,
        );
        check(
          await tx.warehouse.findFirst({
            where: { businessId, id: a.warehouseId },
          }),
        );
        for (const i of o.items) {
          const v = lineKey(i);
          const good = a.sellable[v],
            bad = a.damaged[v];
          check(
            good >= 0 &&
              bad >= 0 &&
              good + bad <= i.quantity - (s.excluded?.[v] ?? 0),
          );
          if (good && i.variantId)
            await move(
              tx,
              businessId,
              m.id,
              i.variantId,
              good,
              'Return inspected',
              id,
              a.warehouseId,
            );
        }
        s.shipping = 'inspected';
        status = 'CANCELLED';
        break;
      }
      case 'collect':
        check(cod && status === 'DELIVERED' && s.payment === 'due');
        s.payment = 'courier';
        break;
      case 'settle':
        check(cod && s.payment === 'courier');
        s.payment = 'settled';
        collectionStatus = 'COLLECTED';
        break;
      case 'quote':
      case 'request': {
        check(
          !s.pending &&
            ['paid', 'settled'].includes(s.payment) &&
            ['NEW', 'CANCELLED', 'DELIVERED'].includes(status),
        );
        const q = quote(o, s, a.units, a.fee, a.reason);
        if (a.action === 'quote') return q;
        s.pending = q;
        data.quote = q;
        break;
      }
      case 'voidRefund':
        check(s.pending);
        delete s.pending;
        break;
      case 'refund': {
        const q = s.pending;
        check(q && q.amount === a.amount);
        reference = 'refund:' + a.reference.toUpperCase();
        data.quote = q;
        s.refunded = (s.refunded ?? 0) + q.amount;
        if (q.fee) s.feeReturned = true;
        const units = (s.units ??= {});
        for (const [v, n] of Object.entries(q.units))
          units[v] = (units[v] ?? 0) + n;
        if (status === 'NEW') {
          s.excluded = { ...units };
          if (o.items.every((i) => units[lineKey(i)] === i.quantity))
            status = 'CANCELLED';
        }
        if (BigInt(s.refunded) === o.total) {
          collectionStatus = 'REFUNDED';
          if (status === 'NEW') status = 'CANCELLED';
        }
        delete s.pending;
        break;
      }
    }
    if (reference) {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${businessId + reference},0))::text`;
      check(
        !(await tx.orderEvent.findFirst({ where: { businessId, reference } })),
      );
    }
    check(
      (
        await tx.order.updateMany({
          where: { businessId, id, version: o.version },
          data: { workflow: s, status, collectionStatus, version },
        })
      ).count,
    );
    if (status !== o.status)
      await tx.orderStatusHistory.create({
        data: { businessId, orderId: id, memberId: m.id, status },
      });
    await tx.orderEvent.create({
      data: {
        businessId,
        orderId: id,
        memberId: m.id,
        version,
        kind: a.action,
        reference,
        evidence,
        data: data as Prisma.InputJsonObject,
      },
    });
    return { version };
  });
}
