import { UnauthorizedException } from '@nestjs/common';
import { ClerkIdentity } from '../../src/modules/auth/index.js';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import request from 'supertest';
import { AnalyticsModule } from '../../src/modules/analytics/index.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';

const shop = '00000000-0000-4000-8000-000000000010';
const path = '/api/v1/businesses/' + shop + '/dashboard';
const db = {
  business: {
    findFirst: vi.fn().mockResolvedValue({ trialEndsAt: null }),
  },
  $transaction: vi
    .fn()
    .mockRejectedValue(new Error('private database message')),
};
let app: INestApplication;
beforeAll(async () => {
  vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_fake');
  vi.stubEnv('CLERK_AUTHORIZED_PARTIES', 'http://localhost:5173');
  const module = await Test.createTestingModule({ imports: [AnalyticsModule] })
    .overrideProvider(PrismaService)
    .useValue(db)
    .compile();
  const auth = module.get(ClerkIdentity);
  vi.spyOn(auth, 'verify').mockImplementation(async (token) => {
    if (token !== 'fixture') throw new UnauthorizedException();
    return { subject: 'owner', organization: 'org_test', secondFactor: false };
  });
  vi.spyOn(auth, 'membership').mockResolvedValue({
    name: 'Test',
    role: 'OWNER',
  });
  app = module.createNestApplication();
  await app.init();
});
afterAll(async () => {
  await app.close();
  vi.unstubAllEnvs();
});
it('requires a verified Clerk identity', async () => {
  await request(app.getHttpServer()).get(path).expect(401);
  await request(app.getHttpServer())
    .get(path)
    .set('Authorization', 'Bearer invalid')
    .expect(401);
  expect(db.$transaction).not.toHaveBeenCalled();
});
it('rejects unknown periods and client privileges', async () => {
  for (const suffix of [
    '?period=all',
    '?role=OWNER',
    '?period=month&period=today',
  ]) {
    await request(app.getHttpServer())
      .get(path + suffix)
      .set('Authorization', 'Bearer fixture')
      .expect(400);
  }
});
it('returns a safe error instead of zeros on database failure', async () => {
  const res = await request(app.getHttpServer())
    .get(path)
    .set('Authorization', 'Bearer fixture')
    .expect(503);
  expect(res.body.error.code).toBe('UNAVAILABLE');
  expect(res.body.error.requestId).toBeTruthy();
  expect(res.text).not.toContain('private database');
});
