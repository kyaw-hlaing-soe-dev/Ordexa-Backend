import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { requireShopMember, type ShopIdentity } from '../memberships/index.js';

const uuidSchema = z.string().uuid();
const telegramUpdateSchema = z
  .object({ update_id: z.number().int().nonnegative().safe() })
  .passthrough();
const updateKinds = [
  'message',
  'edited_message',
  'channel_post',
  'callback_query',
  'my_chat_member',
  'inline_query',
] as const;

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
    const credentialsConfigured = this.hasCredentialsFor(businessId);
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
      if (enabled && !this.hasCredentialsFor(businessId))
        throw new ConflictException(
          'Telegram credentials are not configured for this shop.',
        );
      const config = await tx.telegramConfiguration.upsert({
        where: { businessId },
        create: { businessId, enabled },
        update: { enabled },
        select: { enabled: true, botUsername: true, updatedAt: true },
      });
      const credentialsConfigured = this.hasCredentialsFor(businessId);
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

  async receiveWebhook(body: unknown) {
    const businessId = process.env.TELEGRAM_BUSINESS_ID;
    if (!businessId || !uuidSchema.safeParse(businessId).success)
      throw new ServiceUnavailableException(
        'Telegram webhook is not configured.',
      );
    if (!this.hasCredentialsFor(businessId))
      throw new ServiceUnavailableException(
        'Telegram webhook is not configured.',
      );

    const parsed = telegramUpdateSchema.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException('Invalid Telegram update payload.');

    const config = await this.db.telegramConfiguration.findUnique({
      where: { businessId },
      select: { enabled: true },
    });
    if (!config?.enabled)
      throw new ServiceUnavailableException('Telegram webhook is disabled.');

    const kind = updateKinds.find((key) => key in parsed.data) ?? 'unknown';
    const result = await this.db.telegramWebhookReceipt.createMany({
      data: [
        {
          businessId,
          updateId: BigInt(parsed.data.update_id),
          updateType: kind,
        },
      ],
      skipDuplicates: true,
    });
    return { received: true, duplicate: result.count === 0, processed: false };
  }

  private hasCredentialsFor(businessId: string) {
    return Boolean(
      process.env.TELEGRAM_BOT_TOKEN &&
      process.env.TELEGRAM_WEBHOOK_SECRET &&
      process.env.TELEGRAM_BUSINESS_ID === businessId,
    );
  }
}
