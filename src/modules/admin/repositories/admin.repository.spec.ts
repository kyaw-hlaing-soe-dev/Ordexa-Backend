import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import { AdminRepository } from './admin.repository.js';

describe('AdminRepository AI reporting', () => {
  it('reports bounded job counts without inventing token or cost data', async () => {
    const now = new Date();
    const month = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    );
    const nextMonth = new Date(
      Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1),
    );
    const findMany = vi.fn().mockResolvedValue([
      {
        businessId: 'business-id',
        feature: 'MARKETING_ANALYST',
        status: 'FAILED',
        createdAt: new Date('2026-12-15T17:00:00.000Z'),
      },
      {
        businessId: 'business-id',
        feature: 'MARKETING_ANALYST',
        status: 'COMPLETED',
        createdAt: new Date('2026-12-15T17:20:00.000Z'),
      },
    ]);
    const findMonthly = vi
      .fn()
      .mockResolvedValue([{ businessId: 'business-id', requestsUsed: 3 }]);
    const repository = new AdminRepository({
      aiJob: { findMany },
      aiUsagePeriod: { findMany: findMonthly },
    } as unknown as PrismaService);

    await expect(repository.aiUsage()).resolves.toEqual({
      data: [
        {
          shop: 'business-id',
          day: '2026-12-15',
          feature: 'analyst',
          requests: 2,
          failed: 1,
          input: null,
          output: null,
          cents: null,
        },
      ],
      available: true,
      features: ['analyst', 'planner'],
      monthly: [{ businessId: 'business-id', requestsUsed: 3 }],
      periodStartsAt: month.toISOString(),
      resetsAt: nextMonth.toISOString(),
      truncated: false,
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 50_000 }),
    );
  });

  it('updates and audits the enforced monthly request quota', async () => {
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      platformAdmin: { findFirst: vi.fn().mockResolvedValue({ id: 'admin' }) },
      business: {
        findUnique: vi.fn().mockResolvedValue({ id: 'business-id' }),
      },
      aiUsageLimit: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockResolvedValue({}),
      },
      adminAuditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const db = {
      $transaction: vi.fn((work: (client: typeof tx) => unknown) => work(tx)),
    } as unknown as PrismaService;
    const repository = new AdminRepository(db);

    await repository.updateBusinessAiLimit('admin-grant', 'business-id', {
      enabled: true,
      monthlyRequestLimit: 25,
    });

    expect(tx.aiUsageLimit.upsert).toHaveBeenCalledWith({
      where: { businessId: 'business-id' },
      create: {
        businessId: 'business-id',
        enabled: true,
        monthlyRequestLimit: 25,
      },
      update: { enabled: true, monthlyRequestLimit: 25 },
    });
    expect(tx.adminAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'limits',
          previousValues: { enabled: false, monthly: 0 },
          newValues: { enabled: true, monthly: 25 },
        }),
      }),
    );
  });
});
