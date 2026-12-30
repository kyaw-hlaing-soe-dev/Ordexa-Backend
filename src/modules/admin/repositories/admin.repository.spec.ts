import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import { AdminRepository } from './admin.repository.js';
import { AdminQueries } from './admin-queries.js';

describe('Admin settings and quotas', () => {
  it('reads archived settings without reviving retired options', async () => {
    const db = {
      platformSetting: {
        findFirst: async () => ({
          value: {
            name: 'Local shop',
            analyst: true,
            planner: false,
            assistant: false,
            defaults: { monthly: 42, analyst: 1, planner: 3 },
          },
        }),
      },
    };
    const repository = new AdminQueries(db as unknown as PrismaService);
    const settings = await repository.readSettings();
    expect(settings).toMatchObject({
      name: 'Local shop',
      assistant: false,
      defaults: { monthly: 42 },
    });
    expect(settings).not.toHaveProperty('analyst');
    expect(settings.defaults).not.toHaveProperty('planner');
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
