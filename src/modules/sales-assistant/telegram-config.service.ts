import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { requireShopMember, type ShopIdentity } from '../memberships/index.js';
import { TelegramOrderIntakeService } from './services/telegram-order-intake.service.js';
import type { TelegramReplyOutcome } from './services/telegram-reply.service.js';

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
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(TelegramOrderIntakeService)
    private readonly intake: TelegramOrderIntakeService,
  ) {}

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
    return (await this.receiveWebhookWithOutcome(body)).data;
  }

  async receiveWebhookWithOutcome(body: unknown): Promise<{
    data: {
      received: true;
      duplicate: boolean;
      processed: boolean;
      orderId?: string;
    };
    outcome: TelegramReplyOutcome;
  }> {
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
    const updateId = BigInt(parsed.data.update_id);
    const update = parsed.data as Record<string, unknown>;

    // Receipt claim commits independently so every delivery stays logged even
    // when order parsing or stock checks reject the message.
    const claim = await this.db.$transaction(async (tx) => {
      const inserted = await tx.telegramWebhookReceipt.createMany({
        data: [{ businessId, updateId, updateType: kind }],
        skipDuplicates: true,
      });
      const receipt = await tx.telegramWebhookReceipt.findUniqueOrThrow({
        where: { businessId_updateId: { businessId, updateId } },
        select: { id: true },
      });
      const commandKey = 'telegram:' + receipt.id;
      if (inserted.count === 0) {
        // Wait for an in-flight original processing transaction before replying.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${businessId + ':' + commandKey}, 0))::text`;
        const order = await tx.order.findUnique({
          where: { businessId_commandKey: { businessId, commandKey } },
          select: { id: true },
        });
        return { commandKey, duplicate: true, orderId: order?.id ?? null };
      }
      return { commandKey, duplicate: false, orderId: null };
    });

    if (claim.duplicate) {
      return {
        data: {
          received: true,
          duplicate: true,
          processed: Boolean(claim.orderId),
          ...(claim.orderId ? { orderId: claim.orderId } : {}),
        },
        outcome: claim.orderId ? 'DUPLICATE' : 'NO_MESSAGE',
      };
    }

    // Confirmation, movements and history commit in one transaction.
    // External calls (user reply, diagnostic echo) stay outside it in the controller.
    try {
      const result = await this.db.$transaction(async (tx) =>
        this.intake.handleConfirmedPaste(
          {
            businessId,
            senderId: extractSenderId(update, kind),
            text: extractMessageText(update, kind),
            confirmed: false,
            idempotencyKey: claim.commandKey,
            telegramUpdateId: parsed.data.update_id.toString(),
          },
          tx,
        ),
      );
      if (result.ok)
        return {
          data: {
            received: true,
            duplicate: result.duplicate,
            processed: true,
            orderId: result.orderId,
          },
          outcome: 'ORDER_CONFIRMED',
        };
      return {
        data: { received: true, duplicate: false, processed: false },
        outcome: result.code,
      };
    } catch (error) {
      if (error instanceof ConflictException)
        return {
          data: { received: true, duplicate: false, processed: false },
          outcome: 'STOCK_REJECTED',
        };
      if (
        error instanceof BadRequestException ||
        error instanceof NotFoundException
      )
        return {
          data: { received: true, duplicate: false, processed: false },
          outcome: 'INVALID_ORDER',
        };
      if (error instanceof ServiceUnavailableException)
        return {
          data: { received: true, duplicate: false, processed: false },
          outcome: 'UNAVAILABLE',
        };
      throw error;
    }
  }

  private hasCredentialsFor(businessId: string) {
    return Boolean(
      process.env.TELEGRAM_BOT_TOKEN &&
      process.env.TELEGRAM_WEBHOOK_SECRET &&
      process.env.TELEGRAM_BUSINESS_ID === businessId,
    );
  }
}

function record(update: Record<string, unknown>, key: string) {
  return update[key] && typeof update[key] === 'object'
    ? (update[key] as Record<string, unknown>)
    : null;
}

function extractMessageText(update: Record<string, unknown>, kind: string) {
  const direct = record(update, kind);
  if (!direct) return '';
  if (typeof direct['text'] === 'string') return direct['text'];
  if (typeof direct['caption'] === 'string') return direct['caption'];
  if (kind === 'callback_query' && typeof direct['data'] === 'string')
    return direct['data'];
  return '';
}

function extractSenderId(update: Record<string, unknown>, kind: string) {
  const direct = record(update, kind);
  if (!direct) return '0';
  const from = record(direct, 'from');
  const chat = record(direct, 'chat');
  const id = from?.['id'] ?? chat?.['id'];
  if (typeof id === 'number' && Number.isSafeInteger(id)) return String(id);
  if (typeof id === 'string' && /^\d+$/.test(id)) return id;
  return '0';
}
