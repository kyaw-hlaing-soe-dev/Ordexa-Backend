import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type {
  Prisma,
  BusinessMember,
} from '../../../generated/prisma/client.js';
import {
  customerHistory,
  lockHistory,
  reassignOrders,
} from '../repositories/customer-history.js';
import { addressBook, type changeSchema } from '../dto/customer.dto.js';
import type { z } from 'zod';

export async function correct(
  tx: Prisma.TransactionClient,
  member: BusinessMember,
  sourceId: string,
  input: z.infer<typeof changeSchema>,
  commit?: { key: string; preview: string },
) {
  const { businessId } = member;
  const {
    targetId,
    orderId,
    sourceVersion,
    targetVersion,
    addresses,
    name,
    phone,
  } = input;
  if (sourceId === targetId) throw new BadRequestException();
  // Lock in UUID order, including the target, before reading the current history.
  await tx.$queryRaw`SELECT id FROM customers WHERE business_id=${businessId}::uuid AND id IN (${sourceId}::uuid,${targetId}::uuid) ORDER BY id FOR UPDATE`;
  const pair = await tx.customer.findMany({
    where: { businessId, id: { in: [sourceId, targetId] }, mergedInto: null },
  });
  const from = pair.find((c) => c.id === sourceId),
    to = pair.find((c) => c.id === targetId);
  if (!from || !to) throw new NotFoundException();
  if (from.version !== sourceVersion || to.version !== targetVersion)
    throw new ConflictException();
  if (!orderId) {
    const all = pair.flatMap((c) => addressBook.parse(c.addresses));
    if (
      !name ||
      !addresses ||
      !pair.some((c) => c.name === name) ||
      !pair.some((c) => c.phone === phone) ||
      addresses.some(
        (a) => !all.some((b) => a.label === b.label && a.value === b.value),
      )
    )
      throw new BadRequestException();
  }
  const orders = await lockHistory(tx, businessId, [sourceId, targetId]);
  const affected = orders.filter(
    (o) => o.customer_id === sourceId && (!orderId || orderId === o.id),
  );
  if (
    orderId &&
    (!affected.length || affected[0].version !== input.orderVersion)
  )
    throw new ConflictException();
  const preview = createHash('sha256')
    .update(JSON.stringify([businessId, member.id, sourceId, input, orders]))
    .digest('hex');
  if (!commit) {
    const moving = await customerHistory(tx, businessId, sourceId, 1, orderId);
    const current = await customerHistory(tx, businessId, targetId);
    return {
      preview,
      count: moving.count,
      net: moving.net,
      paid: moving.paid,
      combinedCount: current.count + moving.count,
      combinedNet: String(BigInt(current.net) + BigInt(moving.net)),
      combinedPaid: String(BigInt(current.paid) + BigInt(moving.paid)),
    };
  }
  if (commit.preview !== preview)
    throw new ConflictException('Review the changed profiles');
  const ids = affected.map((o) => o.id);
  await reassignOrders(tx, businessId, sourceId, targetId, ids);
  await tx.customer.update({
    where: { businessId_id: { businessId, id: sourceId } },
    data: orderId ? { version: { increment: 1 } } : { mergedInto: targetId },
  });
  await tx.customer.update({
    where: { businessId_id: { businessId, id: targetId } },
    data: orderId ? { version: { increment: 1 } } : { name, phone, addresses },
  });
  await tx.businessAuditLog.create({
    data: {
      businessId,
      actorId: member.id,
      action: orderId ? 'customer.reassign' : 'customer.merge',
      resourceType: 'customer',
      resourceId: targetId,
      reason: input.reason,
      previousValues: { sourceId },
      newValues: { targetId, orderIds: ids },
      requestId: commit.key,
    },
  });
  return { id: targetId };
}
