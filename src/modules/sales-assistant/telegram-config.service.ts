import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';

import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { requireShopMember, type ShopIdentity } from '../memberships/index.js';
import { configured } from './services/telegram-drafts.js';
export function telegramWebhookSecretMatches(
  expected: string | undefined,
  supplied: string | undefined,
) {
  if (!expected || !supplied) return false;
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  return (
    expectedBytes.byteLength === suppliedBytes.byteLength &&
    timingSafeEqual(expectedBytes, suppliedBytes)
  );
}

@Injectable()
export class TelegramConfigService {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async configuration(identity: ShopIdentity, businessId: string) {
    const config = await this.db.$transaction(async (tx) => {
      const member = await requireShopMember(tx, identity, businessId);
      if (member.role !== 'OWNER') throw new ForbiddenException();
      return tx.telegramConfiguration.findUnique({
        where: { businessId },
        select: { enabled: true, botUsername: true, updatedAt: true },
      });
    });
    const credentialsConfigured = configured(businessId);
    const enabled = config?.enabled ?? false;
    return {
      businessId,
      enabled,
      botUsername: config?.botUsername ?? null,
      credentialsConfigured,
      status: !credentialsConfigured
        ? 'unavailable'
        : enabled
          ? 'configured_unverified'
          : 'disabled',
      providerVerified: false,
      updatedAt: config?.updatedAt.toISOString() ?? null,
    } as const;
  }

  async update(identity: ShopIdentity, businessId: string, enabled: boolean) {
    return this.db.$transaction(async (tx) => {
      const member = await requireShopMember(tx, identity, businessId);
      if (member.role !== 'OWNER')
        throw new ForbiddenException(
          'Only the shop owner can change bot settings.',
        );
      if (enabled && !configured(businessId))
        throw new ConflictException(
          'Telegram credentials are not configured for this shop.',
        );
      const config = await tx.telegramConfiguration.upsert({
        where: { businessId },
        create: { businessId, enabled },
        update: { enabled },
        select: { enabled: true, botUsername: true, updatedAt: true },
      });
      const credentialsConfigured = configured(businessId);
      return {
        businessId,
        enabled: config.enabled,
        botUsername: config.botUsername,
        credentialsConfigured,
        status: !credentialsConfigured
          ? 'unavailable'
          : config.enabled
            ? 'configured_unverified'
            : 'disabled',
        providerVerified: false,
        updatedAt: config.updatedAt.toISOString(),
      } as const;
    });
  }
}
