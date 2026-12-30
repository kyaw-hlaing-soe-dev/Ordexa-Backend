import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import { details, storedSettings } from './stored-settings.js';
const categories = new Set([
  'fashion',
  'beauty',
  'food',
  'electronics',
  'home',
  'other',
]);
function auditValue(value: unknown): string {
  if (value === undefined || value === null) return '—';
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? '—');
}

@Injectable()
export class AdminQueries {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  findAdministrator(subject: string) {
    return this.db.user.findUnique({
      where: { clerkId: subject },
      include: { admin: true },
    });
  }

  async listUsers() {
    const users = await this.db.user.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 500,
      include: { memberships: { select: { businessId: true } } },
    });
    return users.map((user) => ({
      id: user.id,
      name: user.displayName,
      email: user.email,
      active: user.status === 'ACTIVE',
      memberships: user.memberships.map((membership) => membership.businessId),
    }));
  }

  async user(userId: string) {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      include: {
        memberships: {
          orderBy: { createdAt: 'asc' },
          include: { business: { select: { id: true, name: true } } },
        },
      },
    });
    if (!user) throw new NotFoundException();
    return {
      id: user.id,
      name: user.displayName,
      email: user.email,
      active: user.status === 'ACTIVE',
      joined: user.createdAt.toISOString(),
      businesses: user.memberships.map((membership) => ({
        id: membership.business.id,
        name: membership.business.name,
        role: membership.role,
        active: membership.status === 'ACTIVE',
      })),
    };
  }

  async listBusinesses() {
    const businesses = await this.db.business.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 500,
      include: {
        profile: { select: { details: true } },
        aiUsageLimit: {
          select: { enabled: true, monthlyRequestLimit: true },
        },
        members: {
          where: { role: 'OWNER', status: 'ACTIVE' },
          select: { userId: true },
          take: 1,
        },
      },
    });
    return businesses.map((business) => {
      const profile = details(business.profile?.details ?? null);
      return {
        id: business.id,
        name: business.name,
        active: business.status === 'ACTIVE',
        owner: business.members[0]?.userId ?? '',
        phone: typeof profile.phone === 'string' ? profile.phone : '',
        limits: {
          monthly: business.aiUsageLimit?.monthlyRequestLimit ?? 0,
          enabled:
            Boolean(business.aiUsageLimit?.enabled) &&
            (business.aiUsageLimit?.monthlyRequestLimit ?? 0) > 0,
        },
        category:
          typeof profile.category === 'string' &&
          categories.has(profile.category)
            ? profile.category
            : 'other',
        joined: business.createdAt.toISOString(),
      };
    });
  }

  async business(businessId: string) {
    const business = await this.db.business.findUnique({
      where: { id: businessId },
      include: {
        profile: { select: { details: true } },
        members: {
          orderBy: { createdAt: 'asc' },
          include: {
            user: { select: { id: true, displayName: true, email: true } },
          },
        },
      },
    });
    if (!business) throw new NotFoundException();
    const profile = details(business.profile?.details ?? null);
    return {
      id: business.id,
      name: business.name,
      active: business.status === 'ACTIVE',
      joined: business.createdAt.toISOString(),
      profile: business.profile?.details ?? null,
      members: business.members.map((member) => ({
        id: member.id,
        userId: member.user.id,
        name: member.user.displayName,
        email: member.user.email,
        role: member.role,
        status: member.status,
      })),
      category:
        typeof profile.category === 'string' && categories.has(profile.category)
          ? profile.category
          : 'other',
    };
  }

  async listMemberships() {
    const memberships = await this.db.businessMember.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 1000,
      select: { businessId: true, userId: true, role: true },
    });
    return memberships.map((membership) => ({
      shop: membership.businessId,
      user: membership.userId,
      role: membership.role,
    }));
  }

  async listAdministrators() {
    const admins = await this.db.platformAdmin.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      include: { user: { select: { status: true } } },
    });
    return admins.map((admin) => ({
      user: admin.userId,
      role: admin.role,
      active:
        admin.status === 'ACTIVE' &&
        !admin.revokedAt &&
        admin.user.status === 'ACTIVE',
    }));
  }

  async readSettings() {
    const setting = await this.db.platformSetting.findFirst({
      where: { key: 'platform' },
      orderBy: { version: 'desc' },
    });
    return storedSettings(setting?.value);
  }

  async listAuditLogs() {
    const logs = await this.db.adminAuditLog.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 500,
      include: { admin: { select: { userId: true } } },
    });
    const grants = await this.db.platformAdmin.findMany({
      where: {
        id: {
          in: logs.flatMap((log) =>
            log.resourceType === 'platform_admins' && log.resourceId
              ? [log.resourceId]
              : [],
          ),
        },
      },
      select: { id: true, userId: true },
    });
    const targets = new Map(grants.map((g) => [g.id, g.userId]));
    return logs.map((log) => {
      const before = details(log.previousValues);
      const after = details(log.newValues);
      const changes: Record<string, [string, string]> = {};
      for (const [key, next] of Object.entries(after)) {
        const previous = before[key];
        if (JSON.stringify(previous) !== JSON.stringify(next)) {
          changes[key] = [auditValue(previous), auditValue(next)];
        }
      }
      return {
        id: log.id,
        actor: log.admin.userId,
        target:
          log.resourceType === 'platform_admins'
            ? (targets.get(log.resourceId ?? '') ?? 'platform')
            : (log.resourceId ?? 'platform'),
        kind: ['user', 'users', 'platform_admins'].includes(log.resourceType)
          ? 'user'
          : ['business', 'businesses'].includes(log.resourceType)
            ? 'business'
            : 'platform',
        action: ['users', 'businesses'].includes(log.resourceType)
          ? after.status === 'ACTIVE'
            ? 'activate'
            : 'suspend'
          : log.resourceType === 'platform_admins'
            ? after.status === 'ACTIVE'
              ? 'grant'
              : 'revoke'
            : log.resourceType === 'platform_settings'
              ? 'settings'
              : log.action,
        at: log.createdAt.toISOString(),
        success: true,
        reason: log.reason ?? '',
        changes,
      };
    });
  }

  async aiUsage() {
    const now = new Date();
    const month = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    );
    const monthly = await this.db.aiUsagePeriod.findMany({
      where: { month },
      select: { businessId: true, requestsUsed: true },
    });
    return {
      data: [],
      available: false,
      features: [],
      monthly: monthly.map((period) => ({
        businessId: period.businessId,
        requestsUsed: period.requestsUsed,
      })),
      periodStartsAt: month.toISOString(),
      resetsAt: new Date(
        Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1),
      ).toISOString(),
      truncated: false,
    };
  }

  async overview() {
    const [businesses, users, suspendedBusinesses, suspendedUsers] =
      await Promise.all([
        this.db.business.count(),
        this.db.user.count(),
        this.db.business.count({ where: { status: 'SUSPENDED' } }),
        this.db.user.count({ where: { status: 'SUSPENDED' } }),
      ]);
    return { businesses, users, suspendedBusinesses, suspendedUsers };
  }
}
