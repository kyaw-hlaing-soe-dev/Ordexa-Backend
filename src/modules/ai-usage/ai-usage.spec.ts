import { expect, it, vi } from 'vitest';
import type { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AiJobsService } from './ai-jobs.service.js';
import { assertAiUsageAllowed, monthStart } from './ai-usage.policy.js';

it('denies AI usage until a positive enabled monthly limit exists', () => {
  expect(() => assertAiUsageAllowed(null, 0)).toThrow();
  expect(() =>
    assertAiUsageAllowed({ enabled: false, monthlyRequestLimit: 5 }, 0),
  ).toThrow();
  expect(() =>
    assertAiUsageAllowed({ enabled: true, monthlyRequestLimit: 0 }, 0),
  ).toThrow();
});

it('blocks reservations at the configured monthly limit', () => {
  expect(() =>
    assertAiUsageAllowed({ enabled: true, monthlyRequestLimit: 2 }, 2),
  ).toThrow();
  expect(() =>
    assertAiUsageAllowed({ enabled: true, monthlyRequestLimit: 2 }, 1),
  ).not.toThrow();
});

it('uses a UTC month boundary for usage counters', () => {
  expect(monthStart(new Date('2026-12-16T23:59:59.000Z')).toISOString()).toBe(
    '2026-12-01T00:00:00.000Z',
  );
});

it('atomically queues an AI job only after reserving one usage slot', async () => {
  const tx = {
    aiUsageLimit: {
      findUnique: vi.fn().mockResolvedValue({
        enabled: true,
        monthlyRequestLimit: 2,
      }),
    },
    aiUsagePeriod: {
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    aiJob: {
      create: vi.fn().mockResolvedValue({ id: 'job-id', status: 'QUEUED' }),
    },
  };
  const db = {
    $transaction: vi.fn((work: (client: typeof tx) => unknown) => work(tx)),
  } as unknown as PrismaService;
  const service = new AiJobsService(db);

  const queued = await service.enqueue({
    businessId: 'business-id',
    requestedBy: 'member-id',
    feature: 'MARKETING_ANALYST',
    request: { prompt: 'shop' },
    now: new Date('2026-12-16T10:00:00Z'),
  });

  expect(tx.aiUsagePeriod.updateMany).toHaveBeenCalledWith(
    expect.objectContaining({ data: { requestsUsed: { increment: 1 } } }),
  );
  expect(tx.aiJob.create).toHaveBeenCalledOnce();
  expect(queued.status).toBe('QUEUED');
});

it('does not queue a job when the concurrent quota reservation loses', async () => {
  const tx = {
    aiUsageLimit: {
      findUnique: vi.fn().mockResolvedValue({
        enabled: true,
        monthlyRequestLimit: 1,
      }),
    },
    aiUsagePeriod: {
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    aiJob: { create: vi.fn() },
  };
  const db = {
    $transaction: vi.fn((work: (client: typeof tx) => unknown) => work(tx)),
  } as unknown as PrismaService;
  const service = new AiJobsService(db);

  await expect(
    service.enqueue({
      businessId: 'business-id',
      requestedBy: 'member-id',
      feature: 'MARKETING_PLANNER',
      request: { plan: true },
    }),
  ).rejects.toMatchObject({ status: 429 });
  expect(tx.aiJob.create).not.toHaveBeenCalled();
});
