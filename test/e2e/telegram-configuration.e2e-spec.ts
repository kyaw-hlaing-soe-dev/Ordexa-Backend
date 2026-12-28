import { Test } from '@nestjs/testing';
import { UnauthorizedException, type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import request from 'supertest';
import { SalesAssistantModule } from '../../src/modules/sales-assistant/sales-assistant.module.js';
import { ClerkIdentity } from '../../src/modules/auth/index.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { TelegramLocal } from '../../src/modules/sales-assistant/services/telegram-local.js';
const shop = '00000000-0000-4000-8000-000000000099';
const path = '/api/v1/businesses/' + shop + '/sales-assistant/configuration';
const tx = {
  businessMember: {
    findFirst: vi
      .fn()
      .mockResolvedValue({
        id: 'member',
        userId: 'user',
        businessId: shop,
        role: 'STAFF',
        status: 'ACTIVE',
        user: { id: 'user', status: 'ACTIVE' },
        business: { id: shop, status: 'ACTIVE' },
      }),
  },
  telegramConfiguration: {
    findUnique: vi
      .fn()
      .mockResolvedValue({
        enabled: true,
        updatedAt: new Date('2026-12-28T00:00:00Z'),
      }),
  },
};
const db = {
  business: {
    findFirst: vi.fn(async (input) =>
      input.where.id === shop ? { trialEndsAt: null } : null,
    ),
  },
  $transaction: vi.fn(async (fn) => fn(tx)),
};
const verify = vi
  .fn()
  .mockResolvedValue({
    state: 'verified',
    username: 'platform_bot',
    pendingUpdates: 0,
  });
const dispatch = vi
  .fn()
  .mockResolvedValue({ received: true, duplicate: false, processed: false });
let app: INestApplication;
beforeAll(async () => {
  vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_fake');
  vi.stubEnv('CLERK_AUTHORIZED_PARTIES', 'http://localhost:5173');
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'server-only');
  vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 'server-secret');
  vi.stubEnv('TELEGRAM_POLLING', 'false');
  const module = await Test.createTestingModule({
    imports: [SalesAssistantModule],
  })
    .overrideProvider(PrismaService)
    .useValue(db)
    .overrideProvider(TelegramLocal)
    .useValue({ verify, dispatch })
    .compile();
  const auth = module.get(ClerkIdentity);
  vi.spyOn(auth, 'verify').mockImplementation(async (token) => {
    if (token !== 'fixture') throw new UnauthorizedException();
    return { subject: 'user', organization: 'org', secondFactor: false };
  });
  vi.spyOn(auth, 'membership').mockResolvedValue({
    name: 'Staff',
    role: 'STAFF',
  });
  app = module.createNestApplication();
  await app.init();
});
afterAll(async () => {
  await app.close();
  vi.unstubAllEnvs();
});
it('requires authentication and active shop access before querying the bot', async () => {
  verify.mockClear();
  await request(app.getHttpServer()).get(path).expect(401);
  await request(app.getHttpServer())
    .get(path.replace(shop, '00000000-0000-4000-8000-000000000098'))
    .set('Authorization', 'Bearer fixture')
    .expect(403);
  expect(verify).not.toHaveBeenCalled();
});
it('returns a staff-accessible platform link and health, never credentials', async () => {
  const r = await request(app.getHttpServer())
    .get(path)
    .set('Authorization', 'Bearer fixture')
    .expect(200);
  expect(r.headers['cache-control']).toBe('private, no-store');
  expect(r.body.data).toMatchObject({
    businessId: shop,
    botUsername: 'platform_bot',
    deepLink: 'https://t.me/platform_bot?start=shop_' + shop,
    acceptsToken: false,
    health: { mode: 'webhook', state: 'verified', pendingUpdates: 0 },
  });
  expect(JSON.stringify(r.body)).not.toContain('server-only');
  expect(JSON.stringify(r.body)).not.toContain('server-secret');
});
it('denies staff configuration writes', async () => {
  await request(app.getHttpServer())
    .patch(path)
    .set('Authorization', 'Bearer fixture')
    .send({ enabled: true })
    .expect(403);
});
it('keeps webhook secret verification ahead of dispatch', async () => {
  dispatch.mockClear();
  await request(app.getHttpServer())
    .post('/api/v1/sales-assistant/webhook')
    .send({ update_id: 1 })
    .expect(401);
  expect(dispatch).not.toHaveBeenCalled();
  await request(app.getHttpServer())
    .post('/api/v1/sales-assistant/webhook')
    .set('X-Telegram-Bot-Api-Secret-Token', 'server-secret')
    .send({ update_id: 1 })
    .expect(202);
  expect(dispatch).toHaveBeenCalledTimes(1);
});
