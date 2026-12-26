import { seedAdmin } from '../../prisma/seeds/admin.seed.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { ClerkIdentity } from '../../src/modules/auth/index.js';
import { AnalyticsModule } from '../../src/modules/analytics/index.js';

const url = new URL(process.env.DATABASE_URL ?? '');
assert(
  process.env.APP_ENV === 'test' &&
    url.hostname === '127.0.0.1' &&
    url.pathname === '/ordexa_dashboard' &&
    process.env.NODE_ENV !== 'production' &&
    !url.search,
);
const moduleRef = await Test.createTestingModule({
  imports: [AnalyticsModule],
})
  .overrideProvider(ClerkIdentity)
  .useValue({
    verify: async (subject: string) => ({ subject, organization: shop }),
    membership: async (subject: string) => ({
      role:
        subject === staff ? 'STAFF' : subject === manager ? 'MANAGER' : 'OWNER',
    }),
  })
  .compile();
const app = moduleRef.createNestApplication();
await app.init();
const db = app.get(PrismaService);
const owner = randomUUID();
const staff = randomUUID();
const manager = randomUUID();
const shop = randomUUID();
const other = randomUUID();
function read(subject: string, businessId = shop, period = 'today') {
  const header = 'Bearer ' + subject;
  return request(app.getHttpServer())
    .get('/api/v1/businesses/' + businessId + '/dashboard?period=' + period)
    .set('Authorization', header);
}
try {
  await db.$transaction(seedAdmin);
  await db.business.createMany({
    data: [
      { id: shop, clerkOrgId: shop, name: 'Test shop' },
      { id: other, name: 'Separate shop' },
    ],
  });
  const { id: warehouseId } = await db.warehouse.create({
    data: {
      businessId: shop,
      code: 'DEFAULT',
      name: 'Main warehouse',
      isDefault: true,
    },
  });
  for (const [authId, role] of [
    [owner, 'OWNER'],
    [manager, 'MANAGER'],
    [staff, 'STAFF'],
  ] as const) {
    await db.user.create({
      data: {
        authId,
        clerkId: authId,
        displayName: role,
        memberships: { create: { businessId: shop, role } },
      },
    });
  }
  const member = await db.businessMember.findFirstOrThrow({
    where: { businessId: shop, role: 'OWNER' },
  });
  const empty = (await read(owner).expect(200)).body.data;
  assert.deepEqual(empty.summary, { orders: 0, customers: 0, sales: '0' });
  assert.deepEqual(empty.stock, []);
  assert.deepEqual(empty.orders, []);
  const { id: customerId } = await db.customer.create({
    data: { businessId: shop, name: 'မစုစု' },
  });
  const foreign = await db.customer.create({
    data: { businessId: other, name: 'Private' },
  });
  const order = {
    businessId: shop,
    customerId,
    buyerName: 'မစုစု',
    total: 9007199254740993n,
    paymentMethod: 'COD',
  };
  await assert.rejects(
    db.order.create({
      data: { ...order, customerId: foreign.id, number: 'cross' },
    }),
    { code: 'P2003' },
  );
  await db.order.create({
    data: {
      ...order,
      number: 'outside',
      businessId: other,
      customerId: foreign.id,
    },
  });
  const now = new Date();
  const earlier = new Date(now.getTime() - 2 * 86400000);
  await db.order.createMany({
    data: [
      {
        ...order,
        number: '1',
        status: 'DELIVERED',
        createdAt: earlier,
        deliveredAt: now,
      },
      { ...order, number: '2', status: 'CANCELLED' },
      {
        ...order,
        number: '3',
        status: 'PACKED',
        collectionStatus: 'COLLECTED',
      },
      { ...order, number: '4', status: 'NEW' },
      { ...order, number: '5', status: 'CONFIRMED' },
      {
        ...order,
        number: '6',
        status: 'DELIVERED',
        createdAt: earlier,
        deliveredAt: earlier,
        total: 123n,
        collectionStatus: 'COLLECTED',
      },
    ],
  });
  const { id: productId } = await db.product.create({
    data: { businessId: shop, name: 'Tea' },
  });
  for (const remaining of [6, 5, 4, 3, 2, 1, 0]) {
    const { id: variantId } = await db.productVariant.create({
      data: {
        businessId: shop,
        productId,
        sku: 'Tea-' + remaining,
        price: 4000n,
      },
    });
    await db.inventory.create({
      data: { businessId: shop, variantId, warehouseId, available: remaining },
    });
    await assert.rejects(
      db.inventory.update({
        where: {
          businessId_variantId_warehouseId: {
            businessId: shop,
            variantId,
            warehouseId,
          },
        },
        data: { available: -1 },
      }),
    );
  }
  const firstOrder = await db.order.findFirstOrThrow({
    where: { businessId: shop, number: '1' },
  });
  const variant = await db.productVariant.findFirstOrThrow({
    where: { businessId: shop },
  });
  const item = {
    businessId: shop,
    orderId: firstOrder.id,
    variantId: variant.id,
    description: 'Tea',
    quantity: 1,
    unitPrice: order.total,
  };
  await assert.rejects(
    db.orderItem.create({ data: { ...item, businessId: other } }),
    { code: 'P2003' },
  );
  const saved = await db.orderItem.create({ data: item });
  await assert.rejects(
    db.orderItem.update({
      where: { businessId_id: { businessId: shop, id: saved.id } },
      data: { unitPrice: 1n },
    }),
  );
  const data = (await read(owner).expect(200)).body.data;
  assert.deepEqual(data.summary, {
    orders: 4,
    customers: 1,
    sales: '9007199254740993',
  });
  assert.deepEqual(data.tasks, [
    { key: 'confirm', count: 1 },
    { key: 'ship', count: 2 },
    { key: 'payment', count: 3 },
  ]);
  assert.deepEqual(
    data.stock.map((v: { remaining: number }) => v.remaining),
    [0, 1, 2, 3, 4],
  );
  assert.equal(data.orders.length, 5);
  assert(
    data.orders.every(
      (r: { customer: string; id: string }) =>
        r.customer === 'မစုစု' && r.id !== '2',
    ),
  );
  const week = (await read(manager, shop, 'week').expect(200)).body.data;
  assert.deepEqual(week.summary, {
    orders: 6,
    customers: 1,
    sales: '9007199254741116',
  });
  assert.deepEqual(week.tasks, data.tasks);
  // Historical volume must not change current work queues or grow response lists.
  await db.$executeRaw`
    INSERT INTO orders (business_id,customer_id,number,total,payment_method,status,collection_status,created_at,delivered_at)
    SELECT ${shop}::uuid,${customerId}::uuid,'history-'||i, 123,'COD','DELIVERED','COLLECTED',
           now()-interval '101 days',now()-interval '100 days'
    FROM generate_series(1,10000) AS i`;
  const started = performance.now();
  const volume = (await read(owner, shop, 'month').expect(200)).body.data;
  console.log(
    '10,000 historical orders, local dashboard HTTP ms:',
    Math.round(performance.now() - started),
  );
  assert.equal(volume.orders.length, 5);
  assert.deepEqual(volume.tasks, data.tasks);
  assert(
    ['9007199254740993', '9007199254741116'].includes(volume.summary.sales),
  );
  const limited = (await read(staff).expect(200)).body.data;
  assert.deepEqual(limited.summary, {
    orders: 4,
    customers: null,
    sales: null,
  });
  assert(
    limited.orders.every(
      (r: { customer: unknown; amount: unknown }) =>
        r.customer === null && r.amount === null,
    ),
  );
  await read(owner, other).expect(403);
  await db.businessMember.update({
    where: { id: member.id },
    data: { status: 'SUSPENDED' },
  });
  await read(owner).expect(403);
  const admin = await db.platformAdmin.findFirstOrThrow({
    include: { user: true },
  });
  await read(admin.user.authId!).expect(403);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('ordexa.admin_id',${admin.id},true),set_config('ordexa.request_id','dashboard-test',true),set_config('ordexa.reason','fixture',true)`;
    await tx.user.update({
      where: { authId: manager },
      data: { status: 'SUSPENDED' },
    });
  });
  await read(manager).expect(403);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('ordexa.admin_id',${admin.id},true),set_config('ordexa.request_id','dashboard-test',true),set_config('ordexa.reason','fixture',true)`;
    await tx.business.update({
      where: { id: shop },
      data: { status: 'SUSPENDED' },
    });
  });
  await read(staff).expect(403);
  console.log('Dashboard HTTP and PostgreSQL assertions passed');
} finally {
  await app.close();
}
