import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import type { Prisma } from '../../src/generated/prisma/client.js';

const target = new URL(process.env.DATABASE_URL ?? '');
assert(
  process.env.APP_ENV === 'test' &&
    ['127.0.0.1', 'localhost'].includes(target.hostname) &&
    ['/ordexa_test', '/ordexa_dev'].includes(target.pathname) &&
    !target.search,
);
const db = new PrismaService();
const rollback = new Error('Rollback fixture');
async function actor(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT set_config('ordexa.admin_id',${id},true), set_config('ordexa.request_id','test-request',true), set_config('ordexa.reason','test',true)`;
}
try {
  const admin = await db.platformAdmin.findFirstOrThrow();
  const owners = await db.businessMember.findMany({ where: { role: 'OWNER' } });
  assert.equal(owners.length, 2);
  const [first, second] = owners;
  assert.notEqual(first.businessId, second.businessId);
  assert.equal(
    await db.businessMember.count({ where: { userId: admin.userId } }),
    0,
  );
  assert.equal(await db.user.count(), 7);
  assert.equal(await db.businessMember.count(), 6);
  assert.equal(await db.platformAdmin.count(), 1);
  assert.equal(await db.platformSetting.count(), 2);
  assert.equal(await db.adminAuditLog.count(), 3);
  assert.equal(await db.businessProfile.count(), 2);
  const unprotected = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
      AND NOT rowsecurity`;
  assert.deepEqual(unprotected, [], 'All application tables must enable RLS');
  await assert.rejects(
    db.businessInvitation.create({
      data: {
        businessId: first.businessId,
        actorId: second.id,
        email: 'demo@example.invalid',
        role: 'STAFF',
        tokenHash: randomUUID(),
        expiresAt: new Date(Date.now() + 60000),
      },
    }),
    { code: 'P2003' },
  );
  await assert.rejects(
    db.businessAuditLog.create({
      data: {
        businessId: first.businessId,
        actorId: second.id,
        action: 'invalid',
        resourceType: 'test',
        requestId: 'test',
      },
    }),
    { code: 'P2003' },
  );
  await assert.rejects(
    db.$transaction(async (tx) => {
      await actor(tx, first.id);
      await tx.platformAdmin.create({
        data: { userId: first.userId, role: 'SUPER_ADMIN' },
      });
    }),
    /Active Super Admin required/,
  );
  await assert.rejects(
    db.$transaction(async (tx) => {
      await actor(tx, admin.id);
      await tx.platformAdmin.update({
        where: { id: admin.id },
        data: { status: 'SUSPENDED', revokedAt: new Date() },
      });
    }),
    /Active Super Admin required|Last active Super Admin required/,
  );
  await assert.rejects(
    db.$transaction(async (tx) => {
      await actor(tx, admin.id);
      await tx.user.update({
        where: { id: admin.userId },
        data: { status: 'SUSPENDED' },
      });
    }),
    /Active Super Admin required|Last active Super Admin required/,
  );
  await assert.rejects(
    db.adminAuditLog.updateMany({ data: { reason: 'tamper' } }),
    /Append-only/,
  );
  await assert.rejects(
    db.$transaction(async (tx) => {
      await actor(tx, admin.id);
      await tx.platformAdmin.create({
        data: {
          userId: first.userId,
          role: 'SUPER_ADMIN',
          grantedBy: admin.id,
        },
      });
      await tx.user.update({
        where: { id: second.userId },
        data: { status: 'SUSPENDED' },
      });
      await tx.business.update({
        where: { id: second.businessId },
        data: { status: 'SUSPENDED' },
      });
      assert.equal(await tx.businessStatusHistory.count(), 1);
      assert.equal(await tx.accountStatusHistory.count(), 1);
      assert.equal(
        await tx.adminAuditLog.count({ where: { requestId: 'test-request' } }),
        3,
      );
      assert.equal(
        await tx.businessMember.count({
          where: { userId: first.userId, role: 'OWNER' },
        }),
        1,
      );
      throw rollback;
    }),
    (e) => e === rollback,
  );
  assert.equal(await db.adminAuditLog.count(), 3);
  console.log(
    'Verified seed counts, RLS flags, tenant references, grants, suspensions, immutable audit and atomic rollback',
  );
} finally {
  await db.$disconnect();
}
