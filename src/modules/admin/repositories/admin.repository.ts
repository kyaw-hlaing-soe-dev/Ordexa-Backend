import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  Prisma,
  type Prisma as PrismaTypes,
} from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';

import {
  adminAiLimitSchema,
  defaultPlatformSettings,
  platformSettingsSchema,
} from '../dto/admin.dto.js';

const defaultSettings = defaultPlatformSettings;
export {
  adminAiLimitSchema,
  platformSettingsSchema,
  type PlatformSettings,
} from '../dto/admin.dto.js';

const categories = new Set([
  'fashion',
  'beauty',
  'food',
  'electronics',
  'home',
  'other',
]);
const usageRecordLimit = 50_000;
const usageDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Yangon',
});

function details(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function auditValue(value: unknown): string {
  if (value === undefined || value === null) return '—';
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? '—');
}

function json(
  value: object | null,
): PrismaTypes.InputJsonValue | typeof Prisma.DbNull {
  return value === null ? Prisma.DbNull : (value as PrismaTypes.InputJsonValue);
}

@Injectable()
export class AdminRepository {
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
    if (!setting) return defaultSettings;
    const value = details(setting.value);
    const defaults = details(value.defaults);
    return platformSettingsSchema.parse({
      ...defaultSettings,
      ...value,
      defaults: { ...defaultSettings.defaults, ...defaults },
    });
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
    const since = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    const month = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    );
    const [jobs, monthly] = await Promise.all([
      this.db.aiJob.findMany({
        where: { createdAt: { gte: since } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: usageRecordLimit,
        select: {
          businessId: true,
          feature: true,
          status: true,
          createdAt: true,
        },
      }),
      this.db.aiUsagePeriod.findMany({
        where: { month },
        select: { businessId: true, requestsUsed: true },
      }),
    ]);
    const grouped = new Map<
      string,
      {
        shop: string;
        day: string;
        feature: 'analyst' | 'planner';
        requests: number;
        failed: number;
      }
    >();
    for (const job of jobs) {
      const feature =
        job.feature === 'MARKETING_ANALYST' ? 'analyst' : 'planner';
      const day = usageDay.format(job.createdAt);
      const key = `${job.businessId}:${day}:${feature}`;
      const record = grouped.get(key) ?? {
        shop: job.businessId,
        day,
        feature,
        requests: 0,
        failed: 0,
      };
      record.requests += 1;
      if (job.status === 'FAILED') record.failed += 1;
      grouped.set(key, record);
    }
    return {
      data: [...grouped.values()].map((record) => ({
        ...record,
        input: null,
        output: null,
        cents: null,
      })),
      available: true,
      features: ['analyst', 'planner'],
      monthly: monthly.map((period) => ({
        businessId: period.businessId,
        requestsUsed: period.requestsUsed,
      })),
      periodStartsAt: month.toISOString(),
      resetsAt: new Date(
        Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1),
      ).toISOString(),
      truncated: jobs.length === usageRecordLimit,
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

  async setUserStatus(
    adminId: string,
    userId: string,
    status: 'ACTIVE' | 'SUSPENDED',
    reason: string,
  ) {
    return this.db.$transaction(
      async (tx) => {
        await this.assertActor(tx, adminId, reason);
        const user = await tx.user.findUnique({
          where: { id: userId },
          include: { admin: true },
        });
        if (!user) throw new NotFoundException();
        if (user.admin?.id === adminId)
          throw new ConflictException('Cannot change your own account');
        if (user.status === status)
          throw new ConflictException('Account status has changed');
        if (
          status === 'SUSPENDED' &&
          user.admin?.status === 'ACTIVE' &&
          !(await this.hasAnotherActiveAdministrator(tx, user.id))
        )
          throw new ConflictException('An active Super Admin must remain');

        await tx.user.update({ where: { id: userId }, data: { status } });

        return { id: userId, active: status === 'ACTIVE' };
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  async setBusinessStatus(
    adminId: string,
    businessId: string,
    status: 'ACTIVE' | 'SUSPENDED',
    reason: string,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.assertActor(tx, adminId, reason);
      const business = await tx.business.findUnique({
        where: { id: businessId },
      });
      if (!business) throw new NotFoundException();
      if (business.status === status)
        throw new ConflictException('Business status has changed');
      await tx.business.update({
        where: { id: businessId },
        data: { status },
      });

      return { id: businessId, active: status === 'ACTIVE' };
    });
  }

  async grantAdministrator(adminId: string, userId: string) {
    return this.db.$transaction(async (tx) => {
      await this.assertActor(tx, adminId);
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user) throw new NotFoundException();
      if (user.status !== 'ACTIVE')
        throw new ConflictException('Only active users can be administrators');
      const current = await tx.platformAdmin.findUnique({ where: { userId } });
      if (current?.status === 'ACTIVE' && !current.revokedAt)
        throw new ConflictException('User already has a platform grant');
      const admin = current
        ? await tx.platformAdmin.update({
            where: { id: current.id },
            data: {
              role: 'SUPER_ADMIN',
              status: 'ACTIVE',
              revokedAt: null,
              grantedBy: adminId,
              grantedAt: new Date(),
            },
          })
        : await tx.platformAdmin.create({
            data: { userId, role: 'SUPER_ADMIN', grantedBy: adminId },
          });

      return { user: userId, role: admin.role, active: true };
    });
  }

  async revokeAdministrator(adminId: string, userId: string) {
    return this.db.$transaction(
      async (tx) => {
        await this.assertActor(tx, adminId);
        const admin = await tx.platformAdmin.findUnique({
          where: { userId },
          include: { user: { select: { status: true } } },
        });
        if (!admin || admin.status !== 'ACTIVE' || admin.revokedAt)
          throw new NotFoundException();
        if (admin.id === adminId)
          throw new ConflictException('Cannot revoke your own access');
        if (!(await this.hasAnotherActiveAdministrator(tx, userId)))
          throw new ConflictException('An active Super Admin must remain');
        await tx.platformAdmin.update({
          where: { id: admin.id },
          data: { status: 'SUSPENDED', revokedAt: new Date() },
        });

        return { user: userId, role: admin.role, active: false };
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  async updateSettings(adminId: string, candidate: unknown) {
    const value = platformSettingsSchema.parse(candidate);
    return this.db.$transaction(
      async (tx) => {
        await this.assertActor(tx, adminId);
        const latest = await tx.platformSetting.findFirst({
          where: { key: 'platform' },
          orderBy: { version: 'desc' },
        });
        const previous = latest
          ? platformSettingsSchema.parse({
              ...defaultSettings,
              ...details(latest.value),
              defaults: {
                ...defaultSettings.defaults,
                ...details(details(latest.value).defaults),
              },
            })
          : defaultSettings;
        if (
          JSON.stringify(value.defaults) !==
            JSON.stringify(previous.defaults) ||
          value.analyst !== previous.analyst ||
          value.planner !== previous.planner ||
          value.assistant !== previous.assistant
        )
          throw new BadRequestException(
            'AI feature-specific defaults are not available.',
          );
        await tx.platformSetting.create({
          data: {
            key: 'platform',
            version: (latest?.version ?? 0) + 1,
            value: value as PrismaTypes.InputJsonValue,
          },
        });

        return value;
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  async updateBusinessAiLimit(
    adminId: string,
    businessId: string,
    candidate: unknown,
  ) {
    const value = adminAiLimitSchema.parse(candidate);
    return this.db.$transaction(
      async (tx) => {
        await this.assertActor(tx, adminId);
        const business = await tx.business.findUnique({
          where: { id: businessId },
          select: { id: true },
        });
        if (!business) throw new NotFoundException();
        const previous = await tx.aiUsageLimit.findUnique({
          where: { businessId },
        });
        await tx.aiUsageLimit.upsert({
          where: { businessId },
          create: {
            businessId,
            enabled: value.enabled,
            monthlyRequestLimit: value.monthlyRequestLimit,
          },
          update: {
            enabled: value.enabled,
            monthlyRequestLimit: value.monthlyRequestLimit,
          },
        });
        await this.audit(tx, {
          adminId,
          businessId,
          action: 'limits',
          resourceType: 'business',
          resourceId: businessId,
          previousValues: {
            enabled: previous?.enabled ?? false,
            monthly: previous?.monthlyRequestLimit ?? 0,
          },
          newValues: {
            enabled: value.enabled,
            monthly: value.monthlyRequestLimit,
          },
        });
        return {
          businessId,
          ...value,
        };
      },
      { isolationLevel: 'Serializable' },
    );
  }

  private async assertActor(
    tx: Prisma.TransactionClient,
    adminId: string,
    reason = '',
  ) {
    // Serialize before reading state, using the same lock as the audit triggers.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7831041)`;
    await tx.$executeRaw`SELECT set_config('ordexa.admin_id',${adminId},true),
      set_config('ordexa.request_id',${randomUUID()},true), set_config('ordexa.reason',${reason},true)`;

    const grant = await tx.platformAdmin.findFirst({
      where: {
        id: adminId,
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
        revokedAt: null,
        user: { status: 'ACTIVE' },
      },
    });
    if (!grant) throw new ForbiddenException();
  }

  private async hasAnotherActiveAdministrator(
    tx: Prisma.TransactionClient,
    excludedUserId: string,
  ) {
    return (
      (await tx.platformAdmin.count({
        where: {
          userId: { not: excludedUserId },
          role: 'SUPER_ADMIN',
          status: 'ACTIVE',
          revokedAt: null,
          user: { status: 'ACTIVE' },
        },
      })) > 0
    );
  }

  private async audit(
    tx: Prisma.TransactionClient,
    entry: {
      adminId: string;
      businessId?: string;
      action: string;
      resourceType: string;
      resourceId: string | null;
      reason?: string;
      previousValues: object | null;
      newValues: object | null;
    },
  ) {
    await tx.adminAuditLog.create({
      data: {
        ...entry,
        previousValues: json(entry.previousValues),
        newValues: json(entry.newValues),
        requestId: randomUUID(),
      },
    });
  }
}
