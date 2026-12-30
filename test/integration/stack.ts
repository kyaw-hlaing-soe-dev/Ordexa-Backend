import { TelegramDrafts } from '../../src/modules/sales-assistant/services/telegram-drafts.js';
import jpeg from 'jpeg-js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { UnauthorizedException } from '@nestjs/common';
import { seedAdmin } from '../../prisma/seeds/admin.seed.js';
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { ClerkIdentity } from '../../src/modules/auth/index.js';
import { MembershipsModule } from '../../src/modules/memberships/index.js';
import { InventoryModule } from '../../src/modules/inventory/index.js';
import { OrdersModule } from '../../src/modules/orders/index.js';
import { CustomersModule } from '../../src/modules/customers/index.js';
import { BusinessProfileModule } from '../../src/modules/business-profile/index.js';
import { AnalyticsModule } from '../../src/modules/analytics/index.js';
import { AdminModule } from '../../src/modules/admin/index.js';
import { SalesAssistantModule } from '../../src/modules/sales-assistant/index.js';
import { HealthModule } from '../../src/modules/health/index.js';
const url = new URL(process.env.DATABASE_URL ?? '');
assert(
  process.env.APP_ENV === 'test' &&
    process.env.NODE_ENV !== 'production' &&
    url.hostname === '127.0.0.1' &&
    url.pathname === '/ordexa_stack' &&
    !url.search,
);
const run = randomUUID();
const secret = randomUUID();
process.env.TELEGRAM_WEBHOOK_SECRET = secret;
let adminSubject = 'admin' + run;
let browserMode = false;
const staffToken = randomUUID();
const ownerToken = randomUUID();
const adminToken = randomUUID();
const moduleRef = await Test.createTestingModule({
  imports: [
    MembershipsModule,
    InventoryModule,
    OrdersModule,
    CustomersModule,
    BusinessProfileModule,
    AnalyticsModule,
    AdminModule,
    SalesAssistantModule,
    HealthModule,
  ],
})
  .overrideProvider(ClerkIdentity)
  .useValue({
    listOrganizationInvitations: async () => [],
    verify: async (token: string) => {
      if (browserMode) {
        if (token === ownerToken) token = 'owner';
        else if (token === staffToken) token = 'staff';
        else if (token === adminToken) token = 'admin-mfa';
        else throw new UnauthorizedException();
      }
      return {
        subject: token.startsWith('admin') ? adminSubject : token + run,
        organization: token.startsWith('admin')
          ? undefined
          : (token === 'other' ? 'b' : 'a') + run,
        secondFactor: token === 'admin-mfa',
      };
    },
    profile: async (subject: string) => ({
      email: subject + '@example.test',
      emailVerified: true,
      displayName: 'Test',
    }),
    membership: async (subject: string) => ({
      name: 'စမ်းသပ်ဆိုင်',
      role: subject.startsWith('staff')
        ? 'STAFF'
        : subject.startsWith('manager')
          ? 'MANAGER'
          : 'OWNER',
    }),
  })
  .compile();
const app = moduleRef.createNestApplication();
await app.init();
const db = app.get(PrismaService);
const api = request(app.getHttpServer());
const root = '/api/v1';
const telegramProvider = mock.method(
  globalThis,
  'fetch',
  async (input: string) => {
    const requestUrl = new URL(input);
    assert.equal(requestUrl.hostname, 'api.telegram.org');
    if (requestUrl.pathname.endsWith('/getFile'))
      return Response.json({
        ok: true,
        result: { file_path: 'photos/sample.jpg' },
      });
    if (requestUrl.pathname.endsWith('/photos/sample.jpg'))
      return new Response(
        new Uint8Array(
          jpeg.encode({ width: 8, height: 8, data: Buffer.alloc(256) }).data,
        ),
      );
    const method = requestUrl.pathname.split('/').at(-1);
    assert.ok(
      ['getMe', 'getWebhookInfo', 'sendMessage'].includes(method ?? ''),
    );
    const result =
      method === 'getMe'
        ? { is_bot: true, username: 'fixture_bot' }
        : method === 'getWebhookInfo'
          ? { url: 'https://fixture.invalid/webhook', pending_update_count: 0 }
          : { message_id: 1 };
    return Response.json({ ok: true, result });
  },
);
const sync = (token: string) =>
  api
    .post(root + '/auth/sync')
    .set('Authorization', 'Bearer ' + token)
    .expect(201);
try {
  await api.get('/health/live').expect(200);
  await api.get('/health/ready').expect(200);
  await api.get(root + '/auth/me').expect(401);
  const shop: string = (await sync('owner')).body.data.businesses[0].id;
  assert.equal((await sync('owner')).body.data.businesses[0].id, shop);
  for (const token of ['other', 'manager', 'staff']) await sync(token);
  assert.equal(
    (await sync('owner')).body.data.businesses[0].organizationId,
    'a' + run,
  );
  await db.$transaction(seedAdmin);
  const fixture = { authId: '00000000-0000-4000-8000-000000000001' };
  const existing = await db.user.findUniqueOrThrow({ where: fixture });
  if (existing.clerkId) adminSubject = existing.clerkId;
  else
    await db.user.update({
      where: { authId: '00000000-0000-4000-8000-000000000001' },
      data: { clerkId: 'admin' + run },
    });
  const admin = root + '/admin';
  await api
    .get(admin + '/me')
    .set('Authorization', 'Bearer admin')
    .expect(403);
  for (const page of [
    'me',
    'dashboard',
    'users',
    'businesses',
    'memberships',
    'administrators',
    'audit-logs',
    'settings',
    'ai-usage',
  ]) {
    await api
      .get(admin + '/' + page)
      .set('Authorization', 'Bearer admin-mfa')
      .expect(200);
  }
  const base = root + '/businesses/' + shop;
  const read = (path: string, token = 'owner') =>
    api.get(base + path).set('Authorization', 'Bearer ' + token);
  const write = (
    path: string,
    body: object = {},
    key: string = randomUUID(),
    token = 'owner',
  ) =>
    api
      .post(base + path)
      .set('Authorization', 'Bearer ' + token)
      .set('Idempotency-Key', key)
      .send(body);
  await api
    .get(root + '/admin/me')
    .set('Authorization', 'Bearer owner')
    .expect(403);
  for (const path of [
    '/products',
    '/inventory',
    '/inventory/movements',
    '/orders',
    '/customers',
    '/profile',
    '/members',
    '/sales-assistant/configuration',
    '/dashboard',
  ]) {
    console.log('Checking', path);
    await read(path, 'other').expect(403);
    await read(path).expect(200);
  }
  for (const actor of ['manager', 'staff']) {
    await read('/members', actor).expect(403);
  }
  const telegramConfig = '/sales-assistant/configuration';
  for (const actor of ['manager', 'staff']) {
    await read(telegramConfig, actor).expect(200);
    await api
      .patch(base + telegramConfig)
      .set('Authorization', 'Bearer ' + actor)
      .send({ enabled: true })
      .expect(403);
  }
  for (const retired of ['/performance', '/marketing-planner/plans']) {
    await read(retired).expect(404);
    await write(retired, {}).expect(404);
  }
  await write('/products', {}, randomUUID(), 'other').expect(403);

  await read('/orders', 'staff').expect(403);
  await read('/products', 'staff').expect(200);
  const owner = 'Bearer owner';
  const customer = (
    await write('/customers', {
      name: 'Test customer',
      phone: '090010000',
      address: 'Yangon',
    }).expect(201)
  ).body.data;
  const customerPath = '/customers/' + customer.id;
  await read(customerPath).expect(200);
  await api
    .patch(base + customerPath)
    .set('Authorization', owner)
    .set('Idempotency-Key', randomUUID())
    .send({ version: customer.version, name: 'Updated customer' })
    .expect(200);
  assert.match(
    (await read('/customers/export.csv').expect(200)).text,
    /Updated customer/,
  );
  await api
    .delete(base + customerPath)
    .set('Authorization', owner)
    .expect(200);
  await read(customerPath).expect(404);
  const product = {
    name: 'တီရှပ်',
    sku: 'TEE',
    stock: 10,
    price: '25000',
    reorder: 2,
  };
  await write('/products', product, randomUUID(), 'other').expect(403);
  await write('/products', product, randomUUID(), 'staff').expect(403);
  await write('/products', product, randomUUID(), 'manager').expect(201);
  const variantId: string = (await read('/products')).body.data[0].id;
  const where = { businessId: shop, variantId };
  const stock = async () =>
    (await db.inventory.findFirstOrThrow({ where })).available;
  assert.equal(await stock(), 10);
  const checkout = (
    quantity: number,
    key: string = randomUUID(),
    additional: { productId: string; quantity: number }[] = [],
  ) =>
    write(
      '/orders',
      {
        customerId: null,
        customerName: 'Test',
        phone: '090000000',
        deliveryAddress: 'Yangon',
        paymentMethod: 'Cash on Delivery',
        paymentStatus: 'COD',
        discount: 0,
        deliveryFee: 0,
        items: [{ productId: variantId, quantity }, ...additional],
      },
      key,
      'staff',
    );
  const key = randomUUID();
  const [a, b] = await Promise.all([
    checkout(2, key).expect(201),
    checkout(2, key).expect(201),
  ]);
  const id: string = a.body.data.id;
  assert.equal(id, b.body.data.id);
  assert.equal(a.body.data.subtotal, '50000');
  await checkout(3, key).expect(409);
  assert.equal(await db.order.count({ where: { businessId: shop } }), 1);
  const action = (order: string, status: string) =>
    write('/orders/' + order + '/' + status);
  await action(id, 'deliver').expect(409);
  await action(id, 'confirm').expect(200);
  await action(id, 'confirm').expect(200);
  assert.equal(await stock(), 8);
  const flow = (
    order: string,
    version: number,
    action: string,
    fields: object = {},
    actor = 'owner',
    key: string = randomUUID(),
  ) =>
    write(
      '/orders/' + order + '/workflow',
      { version, action, ...fields },
      key,
      actor,
    );
  await action(id, 'pack').expect(200);
  await action(id, 'deliver').expect(409);
  const courier = { courier: 'Local', tracking: '123' };
  await flow(id, 2, 'dispatch', courier).expect(200);
  await flow(id, 3, 'fail', { reason: 'closed' }).expect(200);
  await flow(id, 4, 'dispatch', courier).expect(200);
  await action(id, 'deliver').expect(200);
  const buyerId = (
    await db.order.findFirstOrThrow({ where: { businessId: shop, id } })
  ).customerId;
  const buyerPath = '/customers/' + buyerId;
  const buyer = async (path = buyerPath) =>
    (await read(path, 'manager').expect(200)).body.data;
  await read(buyerPath, 'staff').expect(403);
  await read(buyerPath, 'other').expect(403);
  await read('/customers/export.csv', 'staff').expect(403);
  assert.equal((await buyer()).history.due, '50000');
  const day = new Date(Date.now() + 23400000).toISOString().slice(0, 10);
  const query = '?from=' + day + '&to=' + day;
  const reports = '/sales-overview';
  const sales = async () =>
    (await read(reports + query, 'manager').expect(200)).body.data;
  await read(reports + query, 'staff').expect(403);
  await read(reports + '/export' + query, 'other').expect(403);
  await read(reports + '?from=2026-02-30&to=2026-02-28').expect(400);
  const firstReport = await sales();
  assert.equal(firstReport.sales, '50000');
  assert.equal(firstReport.customerDue, '50000');
  assert.equal(firstReport.products[0].units, 2);
  assert.equal(firstReport.products[0].sales, '50000');
  await flow(id, 6, 'settle').expect(409);
  await flow(id, 6, 'collect').expect(200);
  const duringCollection = (await buyer()).history;
  assert.equal(duringCollection.paid, '50000');
  assert.equal(duringCollection.due, '0');
  const collected = await sales();
  assert.deepEqual(
    [collected.customerDue, collected.courierDue, collected.cod],
    ['0', '50000', '0'],
  );
  await flow(id, 7, 'settle').expect(200);
  assert.equal(await stock(), 8);
  assert.equal(
    (await read('/orders/' + id)).body.data.orderStatus,
    'Delivered',
  );
  assert.equal(
    (await read('/dashboard').expect(200)).body.data.summary.sales,
    '50000',
  );
  assert.equal(
    (await read('/dashboard', 'staff').expect(200)).body.data.summary.sales,
    null,
  );
  const cancelled = (await checkout(1).expect(201)).body.data.id;
  await action(cancelled, 'confirm').expect(200);
  assert.equal(await stock(), 7);
  await action(cancelled, 'cancel').expect(200);
  const count = await db.stockMovement.count({ where });
  await action(cancelled, 'cancel').expect(200);
  assert.equal(await db.stockMovement.count({ where }), count);
  assert.equal(await stock(), 8);
  // Verify cancellations and inventory history through the public API as well as Prisma.
  const history = (await read('/inventory/movements').expect(200)).body.data;
  assert.equal(history.length, count);
  assert.equal(
    history.filter((m: { orderId: string }) => m.orderId === cancelled).length,
    2,
  );
  // A failed second line must roll back stock, history and the order state together.
  await write('/products', { ...product, sku: 'ZERO', stock: 0 }).expect(201);
  const empty = (await read('/products')).body.data.find(
    (row: { sku: string }) => row.sku === 'ZERO',
  );
  const insufficient = (
    await checkout(1, randomUUID(), [
      { productId: empty.id, quantity: 1 },
    ]).expect(201)
  ).body.data.id;
  await action(insufficient, 'confirm').expect(409);
  const rolledBack = (await read('/orders/' + insufficient).expect(200)).body
    .data;
  assert.equal(rolledBack.orderStatus, 'Pending');
  assert.equal(rolledBack.history.length, 1);
  assert.equal(await stock(), 8);
  assert.equal(await db.stockMovement.count({ where }), count);
  const contenders = await Promise.all([
    checkout(8).expect(201),
    checkout(8).expect(201),
  ]);
  const results = await Promise.all(
    contenders.map((r) => action(r.body.data.id, 'confirm')),
  );
  assert.deepEqual(
    results.map((r) => r.status).sort((a, b) => a - b),
    [200, 409],
  );
  assert.equal(await stock(), 0);
  const loser =
    contenders[results.findIndex((r) => r.status === 409)].body.data.id;
  assert.equal(
    (await read('/orders/' + loser)).body.data.orderStatus,
    'Pending',
  );
  assert.equal(await db.stockMovement.count({ where }), count + 1);
  const warehouseId = (await read('/warehouses')).body.data[0].id;
  const batch = {
    name: 'Shirt',
    warehouseId,
    reorder: 4,
    locationAlerts: { [warehouseId]: 0 },
    variants: ['S', 'L'].map((size) => ({
      sku: 'P-' + size,
      price: '12000',
      stock: 5,
      options: [{ name: 'Size', value: size }],
    })),
  };
  const batchKey = randomUUID();
  const saveBatch = () => write('/products/batch', batch, batchKey).expect(201);
  const saved = (await saveBatch()).body.data;
  assert.deepEqual((await saveBatch()).body.data, saved);
  assert.equal(
    (await write('/inventory/receipt', {}, batchKey)).body.data.committed,
    true,
  );
  assert.equal(
    (await write('/inventory/receipt', {}, batchKey, 'manager')).body.data
      .committed,
    false,
  );
  await write('/products/batch', {
    ...batch,
    variants: [{ ...batch.variants[0], sku: 'ROLLBACK' }, batch.variants[1]],
  }).expect(409);
  assert.equal(
    await db.productVariant.count({
      where: { businessId: shop, sku: 'ROLLBACK' },
    }),
    0,
  );
  const v = saved.variants[0].id;
  const quantity = async () =>
    (
      await db.inventory.findFirstOrThrow({
        where: { businessId: shop, variantId: v, warehouseId },
      })
    ).available;
  const sale = (
    await write('/orders', {
      customerId: null,
      customerName: 'Pilot',
      phone: '090000000',
      deliveryAddress: 'Yangon',
      paymentMethod: 'Cash on Delivery',
      paymentStatus: 'COD',
      discount: 0,
      deliveryFee: 0,
      items: [{ productId: v, quantity: 2 }],
    }).expect(201)
  ).body.data;
  assert.equal(sale.subtotal, '24000');
  assert.equal(await quantity(), 5);
  await action(sale.id, 'confirm').expect(200);
  await action(sale.id, 'confirm').expect(200);
  assert.equal(await quantity(), 3);
  const work = (body: object, key: string = randomUUID()) =>
    write('/inventory/work', body, key);
  const start = { action: 'start', warehouseId };
  await write('/inventory/work', start, randomUUID(), 'staff').expect(403);
  await write('/inventory/work', start, randomUUID(), 'other').expect(403);
  const current = (await work(start).expect(200)).body.data;
  const otherId = saved.variants[1].id;
  const review = {
    action: 'review',
    version: 0,
    id: current.id,
    confirm: false,
    quantities: { [v]: 2, [otherId]: 0 },
  };
  await work(review).expect(200);
  assert.equal((await work(start)).body.data.version, 1);
  const change = () =>
    write('/inventory/adjustments', {
      variantId: v,
      warehouseId,
      delta: -1,
      reason: 'Counter sale',
    }).expect(200);
  await change();
  const verify = { ...review, confirm: true, version: 1 };
  const flagged = (await work(verify).expect(200)).body.data;
  assert.equal(
    flagged.rows.find((r: { variantId: string }) => r.variantId === v).changed,
    true,
  );
  assert.equal(
    flagged.rows.find((r: { variantId: string }) => r.variantId === otherId)
      .quantity,
    0,
  );
  await change();
  const again = (await work({ ...verify, version: 2 }).expect(200)).body.data;
  assert.equal(again.version, 3);
  const confirmKey = randomUUID();
  for (let i = 0; i < 2; i++)
    await work({ ...verify, version: 3 }, confirmKey).expect(200);
  assert.equal(await quantity(), 2);
  const preview = {
    action: 'preview',
    format: 'csv',
    file: Buffer.from(
      'group,name,sku,price,quantity,warehouse,Size\n1,Shirt,P-S,12000,15,,S\n2,Tea,001,2400,11,,',
    ).toString('base64'),
  };
  const firstPreview = (await work(preview).expect(200)).body.data;
  const apply = {
    action: 'apply',
    id: firstPreview.id,
    choices: ['replace', 'new'],
  };
  await change();
  await work(apply).expect(409);
  assert.equal(await quantity(), 1);
  apply.id = (await work(preview).expect(200)).body.data.id;
  const applyKey = randomUUID();
  for (let i = 0; i < 2; i++) await work(apply, applyKey).expect(200);
  assert.equal(await quantity(), 15);
  assert.equal(
    await db.productVariant.count({ where: { businessId: shop, sku: '001' } }),
    1,
  );
  const digital = async () =>
    (
      await write(
        '/orders',
        {
          customerId: null,
          customerName: 'New name',
          phone: '090000000',
          deliveryAddress: 'Yangon',
          paymentMethod: 'KPay',
          paymentStatus: 'Prepaid',
          discount: 5000,
          deliveryFee: 3000,
          items: [{ productId: v, quantity: 16 }],
        },
        randomUUID(),
        'staff',
      ).expect(201)
    ).body.data;
  const paid = await digital();
  assert.equal(paid.customerName, 'New name');
  assert.equal(paid.paymentStatus, 'Unverified');
  const amount = Number(paid.totalAmount);
  await action(paid.id, 'confirm').expect(409);
  const proof = {
    reference: 'ABC',
    amount,
    image: jpeg
      .encode({ width: 8, height: 8, data: Buffer.alloc(256) })
      .data.toString('base64'),
  };
  await flow(paid.id, 0, 'submit', { ...proof, image: 'abcd' }, 'staff').expect(
    400,
  );
  await flow(paid.id, 0, 'submit', proof, 'staff').expect(200);
  const verification = { amount, account: 'Shop' };
  await flow(paid.id, 1, 'verify', verification, 'staff').expect(403);
  await flow(paid.id, 1, 'reject', { reason: 'Please retry' }).expect(200);
  await flow(paid.id, 2, 'submit', proof, 'staff').expect(200);
  const receipt = (await read('/orders/' + paid.id)).body.data.events.at(-1);
  assert(!receipt.data.image);
  const proofPath = '/orders/' + paid.id + '/evidence/' + receipt.id;
  await read(proofPath, 'staff').expect(403);
  await read(proofPath, 'other').expect(403);
  await read(proofPath, 'manager').expect(200);
  await flow(paid.id, 3, 'verify', verification, 'manager').expect(200);
  const duplicate = await digital();
  await flow(duplicate.id, 0, 'submit', proof, 'staff').expect(409);
  const contested = { ...proof, reference: 'RESUBMIT' };
  const concurrent = await Promise.all([
    flow(duplicate.id, 0, 'submit', contested, 'staff'),
    flow(duplicate.id, 0, 'submit', contested, 'staff'),
  ]);
  assert.deepEqual(
    concurrent.map((r) => r.status).sort((a, b) => a - b),
    [200, 409],
  );
  const approvals = await Promise.all([
    flow(duplicate.id, 1, 'verify', verification),
    flow(duplicate.id, 1, 'verify', verification, 'manager'),
  ]);
  assert.deepEqual(
    approvals.map((r) => r.status).sort((a, b) => a - b),
    [200, 409],
  );
  await action(paid.id, 'confirm').expect(409);
  await flow(paid.id, 4, 'wait').expect(200);
  assert.equal(await quantity(), 15);
  const partial = { units: { [v]: 1 } };
  const quoted = (await flow(paid.id, 5, 'quote', partial).expect(200)).body
    .data;
  assert.equal(quoted.fee, 0);
  await flow(paid.id, 5, 'request', partial).expect(200);
  await action(paid.id, 'confirm').expect(409);
  const refundKey = randomUUID();
  for (let i = 0; i < 2; i++)
    await flow(
      paid.id,
      6,
      'refund',
      { reference: 'R1', amount: quoted.amount },
      'owner',
      refundKey,
    ).expect(200);
  await action(paid.id, 'confirm').expect(200);
  await action(paid.id, 'pack').expect(200);
  await flow(paid.id, 9, 'dispatch', courier).expect(200);
  await flow(paid.id, 10, 'fail', { reason: 'Closed' }).expect(200);
  await flow(paid.id, 11, 'return').expect(200);
  await flow(paid.id, 12, 'receive').expect(200);
  assert.equal(await quantity(), 0);
  await flow(paid.id, 13, 'inspect', {
    warehouseId,
    sellable: { [v]: 13 },
    damaged: { [v]: 1 },
    reason: 'one missing',
  }).expect(200);
  assert.equal(await quantity(), 13);
  const settled = await sales();
  assert.deepEqual(
    [settled.cod, settled.courierDue, settled.refunds],
    ['50000', '0', String(quoted.amount)],
  );
  assert.equal(settled.digital, String(amount * 2));
  const exportRows = (await read(reports + '/export' + query).expect(200)).body
    .data;
  assert.equal(exportRows.rows.length, settled.count);
  assert.equal(exportRows.sales, settled.sales);
  assert.equal(
    (await read(reports + query + '&search=nonexistent').expect(200)).body.data
      .count,
    0,
  );
  await flow(id, 8, 'request', { units: { [variantId]: 1 } }).expect(200);
  assert.equal((await sales()).sales, settled.sales);
  await flow(id, 9, 'refund', { amount: 25000, reference: 'CODREF' }).expect(
    200,
  );
  const adjusted = await sales();
  assert.equal(BigInt(adjusted.sales), BigInt(settled.sales) - 25000n);
  assert.equal(BigInt(adjusted.refunds), BigInt(settled.refunds) + 25000n);
  assert.equal(
    adjusted.sales,
    (await read('/dashboard')).body.data.summary.sales,
  );
  {
    const firstBuyer = await buyer();
    assert.equal(firstBuyer.history.net, '25000');
    assert.equal(firstBuyer.history.paid, '25000');
    const newProfile = {
      name: 'Second buyer',
      phone: '+95 9 0000 000',
      addresses: [
        { label: 'Work', value: 'Mandalay' },
        { label: 'Home', value: 'Yangon' },
      ],
    };
    const second = (await write('/customers', newProfile).expect(201)).body
      .data;
    assert.equal(second.address, 'Mandalay');
    const lookup = async (customerId?: string) =>
      (
        await write(
          '/orders/contact',
          { phone: '၀၉၀၀၀၀၀၀၀', customerId },
          randomUUID(),
          'staff',
        ).expect(200)
      ).body.data;
    const matches = (await lookup()).matches;
    assert.ok(matches.some((c: { id: string }) => c.id === buyerId));
    assert.ok(matches.some((c: { id: string }) => c.id === second.id));
    assert.deepEqual(
      Object.keys(matches[0]).sort((a, b) => a.localeCompare(b)),
      ['id', 'name'],
    );
    const detail = (await lookup(buyerId)).selected;
    assert.equal(detail.recent.length, 1);
    assert.ok(!('total' in detail.recent[0]));
    const targetPath = '/customers/' + second.id;
    const change = {
      sourceVersion: firstBuyer.version,
      targetId: second.id,
      targetVersion: second.version,
      orderId: id,
      orderVersion: firstBuyer.history.rows[0].version,
      reason: 'Fixture correction',
    };
    await write(buyerPath + '/preview', change, randomUUID(), 'staff').expect(
      403,
    );
    const review = (await write(buyerPath + '/preview', change).expect(201))
      .body.data;
    assert.equal(review.combinedNet, '25000');
    const moveKey = randomUUID();
    const move = () =>
      write(
        buyerPath + '/correct',
        { ...change, preview: review.preview },
        moveKey,
      );
    await move().expect(201);
    await move().expect(201);
    assert.equal((await buyer()).history.count, 0);
    const moved = await buyer(targetPath);
    assert.equal(moved.history.net, '25000');
    assert.equal(moved.history.rows[0].name, 'Test');
    assert.equal(moved.audit.length, 1);
    const merge = {
      targetId: buyerId,
      sourceVersion: moved.version,
      targetVersion: (await buyer()).version,
      reason: 'Reconcile fixture',
      name: firstBuyer.name,
      phone: second.phone,
      addresses: [moved.addresses[1], moved.addresses[0]],
    };
    const preview = (await write(targetPath + '/preview', merge).expect(201))
      .body.data.preview;
    await write(targetPath + '/correct', {
      ...merge,
      phone: firstBuyer.phone,
      preview,
    }).expect(409);
    const race = () => write(targetPath + '/correct', { ...merge, preview });
    const results = await Promise.all([race(), race()]);
    assert.deepEqual(
      results.map((r) => r.status).sort((a, b) => a - b),
      [201, 404],
    );
    await read(targetPath).expect(404);
    const combined = await buyer();
    assert.equal(combined.address, 'Yangon');
    assert.equal(combined.history.paid, '25000');
    assert.equal(combined.audit.length, 2);
    assert.equal((await sales()).sales, adjusted.sales);
    assert.equal(await quantity(), 13);
    const repeat = {
      customerId: buyerId,
      customerVersion: combined.version,
      phone: '090000000',
      customerName: firstBuyer.name,
      addressIndex: 1,
      deliveryAddress: 'Mandalay',
      paymentMethod: 'Cash on Delivery',
      paymentStatus: 'COD',
      discount: 0,
      deliveryFee: 0,
      items: [{ productId: variantId, quantity: 1 }],
    };
    await write('/orders', {
      ...repeat,
      customerVersion: firstBuyer.version,
    }).expect(409);
    await write('/orders', {
      ...repeat,
      deliveryAddress: 'wrong address',
    }).expect(409);
    await write('/orders', { ...repeat, customerId: undefined }).expect(400);
    await write('/orders', repeat, randomUUID(), 'staff').expect(201);
    assert.equal((await buyer()).history.count, 2);
    const addressEdit = (version: number) =>
      api
        .patch(base + buyerPath)
        .set('Authorization', owner)
        .set('Idempotency-Key', randomUUID())
        .send({ version, addresses: [] });
    const edits = await Promise.all([
      addressEdit(combined.version),
      addressEdit(combined.version),
    ]);
    assert.deepEqual(
      edits.map((r) => r.status).sort((a, b) => a - b),
      [200, 409],
    );
    const cleared = await buyer();
    assert.equal(cleared.address, null);
    assert.deepEqual(cleared.addresses, []);
    assert.equal(
      (await read('/orders/' + id)).body.data.deliveryAddress,
      'Yangon',
    );
    await api
      .delete(base + buyerPath)
      .set('Authorization', owner)
      .expect(409);
    console.log('Customer corrections and checkout passed');
  }
  // Verify receipt deduplication before triggering any replies.
  const hook = () =>
    api.post(root + '/sales-assistant/webhook').send({ update_id: Date.now() });
  await hook().expect(401);
  await hook().set('x-telegram-bot-api-secret-token', secret).expect(503);
  process.env.TELEGRAM_BUSINESS_ID = shop;
  process.env.TELEGRAM_BOT_TOKEN = 'local-fixture';
  await api
    .patch(base + '/sales-assistant/configuration')
    .set('Authorization', 'Bearer owner')
    .send({ enabled: true })
    .expect(200);
  const checkBot = () =>
    api.post(base + '/sales-assistant/configuration/check');
  await checkBot().set('Authorization', 'Bearer other').send({}).expect(403);
  const staffCheck = await checkBot()
    .set('Authorization', 'Bearer staff')
    .send({})
    .expect(200);
  assert.equal(staffCheck.body.data.state, 'verified');
  await checkBot()
    .set('Authorization', 'Bearer owner')
    .send({ token: '123456:' + 'x'.repeat(32) })
    .expect(409);
  const update_id = Date.now();
  for (const duplicate of [false, true]) {
    const receipt = await api
      .post(root + '/sales-assistant/webhook')
      .set('x-telegram-bot-api-secret-token', secret)
      .send({
        update_id,
        message: {
          chat: { type: 'private', id: 789 },
          from: { id: 789 },
          text: '/start shop_' + shop,
        },
      })
      .expect(202);
    assert.deepEqual(receipt.body.data, {
      received: true,
      duplicate,
      processed: false,
    });
  }
  const telegram = app.get(TelegramDrafts);
  const pairing = await write(
    '/telegram/pair',
    {},
    randomUUID(),
    'staff',
  ).expect(201);
  let seq = update_id;
  const send = (text: string, id = 123, update = ++seq) =>
    telegram.receive({
      update_id: update,
      message: { chat: { type: 'private', id }, from: { id }, text },
    });
  const pairCommand = '/pair ' + pairing.body.data.code;
  const paired = await send(pairCommand);
  assert.match(paired.reply ?? '', /Connected/);
  const reused = await send(pairCommand, 456);
  assert.match(reused.reply ?? '', /Pair this private chat/);
  const menu = await send('/start');
  assert.ok('markup' in menu);
  const orderButton = menu.markup?.inline_keyboard
    .flat()
    .find((button) => button.callback_data.startsWith('menu:order:'));
  assert.ok(orderButton);
  const orderPrompt = await telegram.receive({
    update_id: ++seq,
    callback_query: {
      id: String(seq),
      data: orderButton.callback_data,
      from: { id: 123 },
      message: { chat: { id: 123, type: 'private' } },
    },
  });
  assert.match(orderPrompt.reply ?? '', /name/i);
  assert.match((await send('/cancel')).reply ?? '', /cancelled/i);

  const inbox = async () =>
    (await read('/telegram', 'staff').expect(200)).body.data.drafts;
  assert.equal((await inbox()).length, 0);
  const seller = await db.telegramSeller.findFirstOrThrow({
    where: { businessId: shop, chat: '123' },
  });
  // Existing web drafts remain reviewable after the switch to guided bot intake.
  const seedDraft = (messages: string[]) =>
    db.telegramDraft.create({
      data: { businessId: shop, memberId: seller.memberId, messages },
    });

  const click = (data: string) =>
    telegram.receive({
      update_id: ++seq,
      callback_query: {
        id: String(seq),
        data,
        from: { id: 123 },
        message: { chat: { id: 123, type: 'private' } },
      },
    });
  const forwardStart = await click('menu:forward:' + shop);
  assert.ok('markup' in forwardStart);
  const done = forwardStart.markup!.inline_keyboard[0][0].callback_data;
  for (const file_id of ['first', 'second']) {
    const forwarded = {
      update_id: ++seq,
      message: {
        chat: { type: 'private', id: 123 },
        from: { id: 123 },
        forward_origin: { type: 'user' },
        caption: 'Su Su',
        photo: [{ width: 8, height: 8, file_id }],
      },
    };
    await telegram.receive(forwarded);
    await telegram.receive(forwarded);
  }
  await click(done);
  await click(done);
  const drafts = await inbox();
  assert.equal(drafts.length, 1);
  assert.deepEqual(drafts[0].messages, ['Su Su', 'Su Su']);
  const photos = drafts[0].images;
  assert.equal(photos.length, 2);
  assert.deepEqual(Object.keys(photos[0]), ['id']);
  const photoPreview =
    '/telegram/drafts/' + drafts[0].id + '/images/' + photos[0].id;
  await read(photoPreview, 'manager').expect(404);
  await read(photoPreview, 'staff').expect(200);
  assert.equal(
    (await read('/telegram').expect(200)).body.data.drafts.length,
    0,
  );
  const draftBody = {
    telegramDraftId: drafts[0].id,
    telegramImageIds: [photos[0].id],
    customerId: null,
    customerName: 'Su Su',
    phone: '09123456789',
    deliveryAddress: 'Yangon',
    paymentMethod: 'Cash on Delivery',
    paymentStatus: 'COD',
    discount: 0,
    deliveryFee: 0,
    items: [
      {
        productId: variantId,
        reviewedPrice: String(
          (
            await db.productVariant.findUniqueOrThrow({
              where: { businessId_id: { businessId: shop, id: variantId } },
            })
          ).price,
        ),
        quantity: 1,
      },
    ],
  };
  const initialDraftStock = await stock();
  await write('/orders', draftBody, randomUUID(), 'manager').expect(409);
  await write(
    '/orders',
    {
      ...draftBody,
      items: [
        { productId: variantId, quantity: 1, reviewedPrice: '99999999999999' },
      ],
    },
    randomUUID(),
    'staff',
  ).expect(409);
  assert.equal((await inbox()).length, 1);
  const submitDraft = () =>
    write('/orders', draftBody, randomUUID(), 'staff').expect(201);
  const [firstDraft, secondDraft] = await Promise.all([
    submitDraft(),
    submitDraft(),
  ]);
  assert.equal(firstDraft.body.data.id, secondDraft.body.data.id);
  const photoPath =
    '/orders/' + firstDraft.body.data.id + '/images/' + photos[0].id;
  await read(photoPath, 'staff').expect(403);
  await read(photoPath, 'manager').expect(200);
  await read(photoPreview, 'staff').expect(404);
  assert.equal(
    await db.telegramImage.count({ where: { id: photos[1].id } }),
    0,
  );
  assert.equal(firstDraft.body.data.source, 'Telegram Bot');
  assert.equal(firstDraft.body.data.orderStatus, 'Pending');
  assert.equal(await stock(), initialDraftStock);
  assert.equal((await inbox()).length, 0);
  console.log(
    'Telegram pairing, cancellation, draft isolation and concurrent submission passed',
  );
  for (const action of ['suspend', 'activate']) {
    await api
      .post(admin + '/businesses/' + shop + '/' + action)
      .set('Authorization', 'Bearer admin-mfa')
      .send({ reason: 'Integration verification' })
      .expect(201);
    await read('/products').expect(action === 'suspend' ? 403 : 200);
  }
  assert.equal(
    await db.businessStatusHistory.count({ where: { businessId: shop } }),
    2,
  );
  const logs = await api
    .get(admin + '/audit-logs')
    .set('Authorization', 'Bearer admin-mfa')
    .expect(200);
  assert.deepEqual(
    logs.body.data
      .filter((log: { target: string }) => log.target === shop)
      .map((log: { action: string }) => log.action),
    ['activate', 'suspend'],
  );
  const userId = (
    await db.user.findUniqueOrThrow({ where: { clerkId: 'manager' + run } })
  ).id;
  const mfa = 'Bearer admin-mfa';
  await api
    .post(admin + '/administrators')
    .set('Authorization', mfa)
    .send({ userId })
    .expect(201);
  await api
    .patch(admin + '/administrators/' + userId)
    .set('Authorization', mfa)
    .send({ action: 'revoke' })
    .expect(200);
  await api
    .patch(admin + '/administrators/' + existing.id)
    .set('Authorization', mfa)
    .send({ action: 'revoke' })
    .expect(409);
  for (const action of ['suspend', 'activate']) {
    await api
      .post(admin + '/users/' + userId + '/' + action)
      .set('Authorization', mfa)
      .send({ reason: 'Local test' })
      .expect(201);
    await read('/products', 'manager').expect(action === 'suspend' ? 403 : 200);
  }
  await api
    .patch(admin + '/businesses/' + shop + '/ai-limits')
    .set('Authorization', mfa)
    .send({ enabled: true, monthlyRequestLimit: 1 })
    .expect(200);
  const settings = (
    await api.get(admin + '/settings').set('Authorization', mfa)
  ).body.data;
  await api
    .patch(admin + '/settings')
    .set('Authorization', mfa)
    .send(settings)
    .expect(200);
  if (process.env.ORDEXA_BROWSER_TEST) {
    const browserDraft = await seedDraft([
      'Name: Telegram buyer',
      'Phone: 09112233445',
      'Address: Yangon',
      'sku=WEB123 qty=2',
    ]);
    await db.telegramImage.create({
      data: { businessId: shop, draftId: browserDraft.id, fileId: 'fixture' },
    });
    browserMode = true;
    await app.listen(0, '127.0.0.1');
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [process.env.ORDEXA_BROWSER_TEST],
      {
        env: {
          ORDEXA_VISUAL_QA: process.env.ORDEXA_VISUAL_QA,
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          TMPDIR: process.env.TMPDIR,
          ORDEXA_STACK_API: await app.getUrl(),
          ORDEXA_ORG: 'a' + run,
          ORDEXA_OWNER_TOKEN: ownerToken,
          ORDEXA_STAFF_TOKEN: staffToken,
          ORDEXA_ADMIN_TOKEN: adminToken,
        },
        timeout: 120000,
      },
    );
    console.log(stdout);
    browserMode = false;
  }
  // Yangon midnight separates sales, while a later refund changes only the original sale.
  const { customerId, creatorId, paymentMethod } =
    await db.order.findFirstOrThrow({ where: { businessId: shop, id } });
  assert.ok(creatorId);
  const historyOrder = {
    businessId: shop,
    customerId,
    creatorId,
    paymentMethod,
    status: 'DELIVERED' as const,
    total: 50000n,
  };
  const before = new Date('2024-01-31T17:29:59Z');
  const after = new Date('2024-01-31T17:30:00Z');
  const original = await db.order.create({
    data: {
      ...historyOrder,
      number: 'history-first',
      createdAt: before,
      deliveredAt: before,
      workflow: { refunded: 10000 },
    },
  });
  await db.orderEvent.create({
    data: {
      businessId: shop,
      orderId: original.id,
      memberId: creatorId,
      version: 1,
      kind: 'refund',
      createdAt: after,
      data: { quote: { amount: 10000 } },
    },
  });
  await db.order.createMany({
    data: Array.from({ length: 10000 }, (_, i) => ({
      ...historyOrder,
      number: 'history-' + i,
      createdAt: after,
      deliveredAt: after,
    })),
  });
  const jan = (
    await read(
      reports + '?from=2024-01-31&to=2024-01-31&search=history-',
    ).expect(200)
  ).body.data;
  assert.equal(jan.sales, '40000');
  assert.equal(jan.refunds, '0');
  const feb = '?from=2024-02-01&to=2024-02-01&search=history-';
  const startReport = performance.now();
  const pageTwo = (await read(reports + feb + '&page=2').expect(200)).body.data;
  console.log(
    '10k sales report ms',
    Math.round(performance.now() - startReport),
  );
  assert.equal(pageTwo.sales, '500000000');
  assert.deepEqual(pageTwo.daily, [
    { date: '2024-02-01', sales: '500000000', orders: 10000 },
  ]);
  assert.equal(pageTwo.refunds, '10000');
  assert.equal(pageTwo.count, 10001);
  assert.equal(pageTwo.rows.length, 25);
  const full = (await read(reports + '/export' + feb).expect(200)).body.data;
  assert.equal(full.rows.length, 10001);
  assert.deepEqual(pageTwo.rows, full.rows.slice(25, 50));
  const started = performance.now();
  const large = await buyer(buyerPath + '?page=2');
  assert.equal(large.history.rows.length, 20);
  assert.equal(large.history.count, 10003);
  console.log(
    '10k customer profile ms',
    Math.round(performance.now() - started),
  );
  console.log('Stack checks passed');
} finally {
  telegramProvider.mock.restore();
  await app.close();
}
