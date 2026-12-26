import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { SessionRequest } from '../../auth/index.js';
import { ShopService } from '../../memberships/index.js';
import {
  defaultShopSettings,
  shopSettingsSchema,
  type ShopSettings,
} from '../../../common/shop-settings.js';
import type { z } from 'zod';
import { profileSchema } from '../profile.dto.js';

type Profile = z.infer<typeof profileSchema>;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

@Injectable()
export class BusinessProfileService {
  constructor(@Inject(ShopService) private readonly shop: ShopService) {}

  read(req: SessionRequest, businessId: string) {
    return this.shop.run(req, businessId, 'checkout', async (tx) => {
      const details = await tx.businessProfile.findUnique({
        where: { businessId },
        select: { details: true },
      });
      if (!details?.details) return null;
      const { settings: _settings, ...profile } = record(details.details);
      return Object.keys(profile).length ? profile : null;
    });
  }

  settings(req: SessionRequest, businessId: string) {
    return this.shop.run(req, businessId, 'checkout', async (tx) => {
      const [profile, warehouse] = await Promise.all([
        tx.businessProfile.findUnique({
          where: { businessId },
          select: { details: true },
        }),
        tx.warehouse.findFirst({
          where: { businessId, isDefault: true },
          select: { id: true },
        }),
      ]);
      const stored = shopSettingsSchema.safeParse(
        record(profile?.details).settings,
      );
      return {
        ...defaultShopSettings,
        ...(stored.success ? stored.data : {}),
        defaultWarehouseId: stored.success
          ? (stored.data.defaultWarehouseId ?? warehouse?.id ?? null)
          : (warehouse?.id ?? null),
      };
    });
  }

  saveSettings(
    req: SessionRequest,
    businessId: string,
    settings: ShopSettings,
  ) {
    return this.shop.run(req, businessId, 'owner', async (tx, actor) => {
      if (settings.defaultWarehouseId) {
        const warehouse = await tx.warehouse.findFirst({
          where: { id: settings.defaultWarehouseId, businessId },
          select: { id: true },
        });
        if (!warehouse) throw new NotFoundException('Warehouse not found');
        await tx.warehouse.updateMany({
          where: { businessId, isDefault: true },
          data: { isDefault: false },
        });
        await tx.warehouse.update({
          where: { businessId_id: { businessId, id: warehouse.id } },
          data: { isDefault: true },
        });
      }
      const current = await tx.businessProfile.findUnique({
        where: { businessId },
        select: { id: true, details: true },
      });
      const details = record(current?.details);
      const profile = await tx.businessProfile.upsert({
        where: { businessId },
        create: { businessId, details: { ...details, settings } },
        update: {
          details: { ...details, settings } as Prisma.InputJsonObject,
        },
        select: { id: true },
      });
      await tx.businessAuditLog.create({
        data: {
          businessId,
          actorId: actor.id,
          action: 'settings.updated',
          resourceType: 'business_settings',
          resourceId: profile.id,
          previousValues: { settings: details.settings ?? null },
          newValues: { settings },
          requestId: randomUUID(),
        },
      });
      return settings;
    });
  }

  save(req: SessionRequest, businessId: string, details: Profile) {
    return this.shop.run(req, businessId, 'owner', async (tx, actor) => {
      const current = await tx.business.findUnique({
        where: { id: businessId },
        select: {
          name: true,
          profile: { select: { id: true, details: true } },
        },
      });
      if (!current) throw new NotFoundException();
      await tx.business.update({
        where: { id: businessId },
        data: { name: details.name },
      });
      const previousDetails = record(current.profile?.details);
      const profile = await tx.businessProfile.upsert({
        where: { businessId },
        create: { businessId, details },
        update: {
          details: {
            ...details,
            ...(previousDetails.settings !== undefined
              ? { settings: previousDetails.settings }
              : {}),
          } as Prisma.InputJsonObject,
        },
      });
      await tx.businessAuditLog.create({
        data: {
          businessId,
          actorId: actor.id,
          action: 'profile.updated',
          resourceType: 'business_profile',
          resourceId: profile.id,
          previousValues: {
            name: current.name,
            category: previousDetails.category ?? null,
          },
          newValues: { name: details.name, category: details.category },
          requestId: randomUUID(),
        },
      });
      return details;
    });
  }
}
