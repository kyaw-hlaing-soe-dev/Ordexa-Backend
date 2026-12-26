import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ClerkIdentity } from '../clerk-identity.js';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import { SessionAuthGuard } from './session-auth.guard.js';

function context(request: object) {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as never;
}

describe('SessionAuthGuard', () => {
  it('rejects an ambiguous business route parameter before querying a shop', async () => {
    const identity = {
      verify: vi.fn().mockResolvedValue({
        subject: 'user_test',
        organization: 'org_test',
        secondFactor: false,
      }),
      membership: vi.fn(),
    };
    const findFirst = vi.fn();
    const guard = new SessionAuthGuard(
      identity as unknown as ClerkIdentity,
      { business: { findFirst } } as unknown as PrismaService,
    );
    const request = {
      headers: { authorization: 'Bearer token_test' },
      params: { businessId: ['shop_a', 'shop_b'] },
    };

    await expect(guard.canActivate(context(request))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('accepts a valid shop route and records the verified member role', async () => {
    const identity = {
      verify: vi.fn().mockResolvedValue({
        subject: 'user_test',
        organization: 'org_test',
        secondFactor: false,
      }),
      membership: vi.fn().mockResolvedValue({ name: 'Shop', role: 'MANAGER' }),
    };
    const findFirst = vi.fn().mockResolvedValue({ trialEndsAt: null });
    const guard = new SessionAuthGuard(
      identity as unknown as ClerkIdentity,
      { business: { findFirst } } as unknown as PrismaService,
    );
    const request = {
      headers: { authorization: 'Bearer token_test' },
      params: { businessId: 'shop_a' },
    } as {
      headers: { authorization: string };
      params: { businessId: string };
      shopRole?: string;
    };

    await expect(guard.canActivate(context(request))).resolves.toBe(true);
    expect(request.shopRole).toBe('MANAGER');
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: 'shop_a', clerkOrgId: 'org_test' },
      select: { trialEndsAt: true },
    });
  });
});
