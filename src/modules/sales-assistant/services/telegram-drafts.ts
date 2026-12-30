import {
  BadRequestException,
  NotFoundException,
  ConflictException,
  Injectable,
  Inject,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import {
  requireShopMember,
  type ShopIdentity,
} from '../../memberships/index.js';

import { mainMenu, TelegramSession } from './telegram-session.js';

import { forwardedOrder } from './forwarded-order.js';
import { downloadPhoto } from './telegram-photo.js';
type Tx = Prisma.TransactionClient;
const updateSchema = z.object({
  update_id: z.int().nonnegative(),
  message: z.unknown().optional(),
  callback_query: z.unknown().optional(),
});
const messageSchema = z.object({
  chat: z.object({ type: z.literal('private'), id: z.int().positive() }),
  from: z.object({
    id: z.int().positive(),
    is_bot: z.literal(false).optional(),
  }),
  text: z.string().optional(),
  caption: z.string().optional(),
  photo: z
    .array(
      z.object({
        file_id: z.string().min(1).max(1024),
        width: z.int(),
        height: z.int(),
      }),
    )
    .optional(),
  forward_origin: z.unknown().optional(),
});
const digest = (code: string) =>
  createHash('sha256').update(code).digest('hex');
export function polling() {
  return (
    process.env.TELEGRAM_POLLING === 'true' &&
    process.env.NODE_ENV !== 'production' &&
    process.env.APP_ENV !== 'production'
  );
}
// Credentials are supplied only by the backend environment, including polling.
export function botToken() {
  return process.env.TELEGRAM_BOT_TOKEN;
}
export function acceptsLocalToken(_shop: string) {
  return false;
}
export function installLocalToken(_shop: string, _token: string) {
  throw new ConflictException('Configure Telegram credentials on the backend.');
}
export function configured(_shop: string) {
  return Boolean(
    botToken() && (polling() || process.env.TELEGRAM_WEBHOOK_SECRET),
  );
}
async function lock(tx: Tx, shop: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'telegram:' + shop},0))::text`;
}
async function enabled(tx: Tx, businessId: string) {
  return (
    configured(businessId) &&
    !!(
      await tx.telegramConfiguration.findUnique({
        where: {
          businessId,
          business: {
            status: 'ACTIVE',
            OR: [{ trialEndsAt: null }, { trialEndsAt: { gt: new Date() } }],
          },
        },
      })
    )?.enabled
  );
}

@Injectable()
export class TelegramDrafts {
  constructor(
    @Inject(PrismaService) private db: PrismaService,
    @Inject(TelegramSession) private sessions: TelegramSession,
  ) {}
  async inbox(actor: ShopIdentity, businessId: string) {
    return this.db.$transaction(async (tx) => {
      const { id: memberId } = await requireShopMember(tx, actor, businessId);
      const where = { businessId, memberId };
      const seller = await tx.telegramSeller.findUnique({
        where: { businessId_memberId: where },
      });
      return {
        enabled: await enabled(tx, businessId),
        paired: Boolean(seller?.chat),
        drafts: await tx.telegramDraft.findMany({
          where,
          select: {
            id: true,
            images: { select: { id: true } },
            messages: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'asc' },
          take: 50,
        }),
      };
    });
  }
  async image(
    actor: ShopIdentity,
    businessId: string,
    draftId: string,
    id: string,
  ) {
    const image = await this.db.$transaction(async (tx) => {
      const { id: memberId } = await requireShopMember(tx, actor, businessId);
      return tx.telegramImage.findFirst({
        where: { businessId, draftId, id, draft: { memberId } },
      });
    });
    if (!image?.fileId) throw new NotFoundException();
    if (image.bytes) return Buffer.from(image.bytes).toString('base64');
    const bytes = await downloadPhoto(botToken(), image.fileId);
    const saved = await this.db.telegramImage.updateMany({
      where: { businessId, draftId, id },
      data: { bytes },
    });
    if (!saved.count) throw new NotFoundException();
    return Buffer.from(bytes).toString('base64');
  }
  async pair(actor: ShopIdentity, businessId: string, disconnect = false) {
    return this.db.$transaction(async (tx) => {
      const { id: memberId } = await requireShopMember(tx, actor, businessId);
      await lock(tx, businessId);
      const where = { businessId, memberId };
      if (disconnect) {
        await tx.telegramSeller.deleteMany({ where });
        return { disconnected: true };
      }
      if (!(await enabled(tx, businessId))) throw new ConflictException();
      const code = randomBytes(12).toString('hex');
      const data = {
        code: digest(code),
        expires: new Date(Date.now() + 300000),
      };
      await tx.telegramSeller.upsert({
        where: { businessId_memberId: where },
        update: data,
        create: { ...where, ...data },
      });
      return { code, expires: data.expires };
    });
  }
  async discard(actor: ShopIdentity, businessId: string, id: string) {
    return this.db.$transaction(async (tx) => {
      const { id: memberId } = await requireShopMember(tx, actor, businessId);
      return tx.telegramDraft.deleteMany({
        where: { businessId, memberId, id },
      });
    });
  }
  async receive(body: unknown) {
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException();
    if (!configured('')) throw new ServiceUnavailableException();
    const message = messageSchema.safeParse(parsed.data.message);
    const callback = z
      .object({
        id: z.string(),
        data: z.string().max(64),
        from: z.object({
          id: z.int().positive(),
          is_bot: z.literal(false).optional(),
        }),
        message: z.object({
          chat: z.object({
            type: z.literal('private'),
            id: z.int().positive(),
          }),
        }),
      })
      .safeParse(parsed.data.callback_query);
    const validCallback =
      callback.success &&
      callback.data.from.id === callback.data.message.chat.id;
    const chatId = validCallback
      ? callback.data.from.id
      : message.success
        ? message.data.chat.id
        : undefined;
    try {
      return await this.db.$transaction(async (tx) => {
        await lock(tx, 'platform-updates');
        const duplicate = await tx.telegramWebhookReceipt.findFirst({
          where: { updateId: BigInt(parsed.data.update_id) },
          select: { id: true, reply: true },
        });
        if (duplicate) {
          const saved = z
            .object({
              chat: z.string(),
              text: z.string(),
              markup: z
                .object({
                  inline_keyboard: z.array(
                    z.array(
                      z.object({ text: z.string(), callback_data: z.string() }),
                    ),
                  ),
                })
                .optional(),
              processed: z.boolean().optional(),
            })
            .safeParse(duplicate.reply);
          return {
            data: {
              received: true,
              duplicate: true,
              processed: saved.success
                ? (saved.data.processed ?? false)
                : false,
            },
            ...(saved.success
              ? {
                  chat: saved.data.chat,
                  reply: saved.data.text,
                  markup: saved.data.markup,
                }
              : {}),
            callbackId: validCallback ? callback.data.id : undefined,
          };
        }
        if (
          !chatId ||
          (!validCallback &&
            (!message.success || message.data.from.id !== chatId))
        )
          return {
            data: { received: true, duplicate: false, processed: false },
          };
        const chat = String(chatId);
        const text = message.success
          ? (message.data.text ?? message.data.caption ?? '').trim()
          : '';
        const command =
          message.success && message.data.forward_origin ? '' : text;
        const deepLink =
          /^\/start(?:@[a-z0-9_]+)?\s+shop_([0-9a-f-]{36})$/i.exec(
            command,
          )?.[1];
        const pairCode = /^\/(?:start|pair)\s+([0-9a-f]{24})$/i.exec(
          command,
        )?.[1];
        const pairing = pairCode
          ? await tx.telegramSeller.findFirst({
              where: { code: digest(pairCode), expires: { gt: new Date() } },
            })
          : null;
        const binding = await tx.telegramChat.findUnique({ where: { chat } });
        const businessId =
          deepLink ??
          pairing?.businessId ??
          binding?.businessId ??
          process.env.TELEGRAM_BUSINESS_ID;
        if (!businessId || !z.string().uuid().safeParse(businessId).success)
          return {
            data: { received: true, duplicate: false, processed: false },
            chat,
            reply:
              '🟣 Ordexa မှ ကြိုဆိုပါတယ်။ ဆိုင်လင့်ခ်ကို ဖွင့်ပါ၊ ဒါမှမဟုတ် Ordexa ကနေ ဒီချတ်ကို ချိတ်ဆက်ပါ။',
          };
        if (!(await enabled(tx, businessId)))
          return {
            data: { received: true, duplicate: false, processed: false },
            chat,
            reply: 'ဒီဆိုင်ကို လောလောဆယ် အသုံးပြုလို့ မရပါ။ ဖွင့်ထားတဲ့ဆိုင်ရဲ့ လင့်ခ်ကို သုံးပါ။',
          };
        if (deepLink || pairing) {
          await tx.telegramChat.upsert({
            where: { chat },
            create: { chat, businessId },
            update: { businessId },
          });
          // Switching shops invalidates all old summaries for this chat.
          await tx.telegramSeller.updateMany({
            where: { chat },
            data: { messages: [] },
          });
        }
        const receipt = await tx.telegramWebhookReceipt.createMany({
          data: [
            {
              businessId,
              updateId: BigInt(parsed.data.update_id),
              updateType: validCallback
                ? 'callback_query'
                : message.success
                  ? 'message'
                  : 'other',
            },
          ],
          skipDuplicates: true,
        });
        const data = {
          received: true,
          duplicate: !receipt.count,
          processed: false,
        };
        if (
          !receipt.count ||
          (!validCallback &&
            (!message.success || message.data.chat.id !== message.data.from.id))
        )
          return {
            data,
            callbackId: validCallback ? callback.data.id : undefined,
          };
        const reply = structuredClone(
          await this.process(
            tx,
            businessId,
            chat,
            text,
            message.success && Boolean(message.data.forward_origin),
            String(parsed.data.update_id),
            validCallback ? callback.data.data : undefined,
            message.success
              ? message.data.photo
                  ?.filter((p) => Math.max(p.width, p.height) <= 1280)
                  .at(-1)?.file_id
              : undefined,
          ),
        );
        if (reply.markup) {
          reply.markup = {
            inline_keyboard: reply.markup.inline_keyboard.map((row) =>
              row.map((button) => ({
                ...button,
                callback_data: button.callback_data.startsWith('menu:')
                  ? button.callback_data + ':' + businessId
                  : button.callback_data,
              })),
            ),
          };
        }
        await tx.telegramWebhookReceipt.updateMany({
          where: { businessId, updateId: BigInt(parsed.data.update_id) },
          data: { reply: JSON.parse(JSON.stringify({ chat, ...reply })) },
        });
        return {
          data: { ...data, processed: reply.processed ?? false },
          chat,
          reply: reply.text,
          markup: reply.markup,
          callbackId: validCallback ? callback.data.id : undefined,
        };
      });
    } catch (error) {
      // Receipt, session and order have all rolled back; retry the same session key.
      if (
        chatId &&
        (error instanceof BadRequestException ||
          error instanceof ConflictException)
      )
        return {
          data: { received: true, duplicate: false, processed: false },
          chat: String(chatId),
          reply:
            'Order could not be confirmed. Check stock, prices and shop settings. Tap Edit to review again, or retry Confirm Order.',
          callbackId: validCallback ? callback.data.id : undefined,
        };
      throw error;
    }
  }
  private async process(
    tx: Tx,
    businessId: string,
    chat: string,
    text: string,
    forwarded: boolean,
    updateId: string,
    callback?: string,
    photo?: string,
  ) {
    const command = forwarded ? '' : text;
    const code = /^\/(?:start|pair)\s+([0-9a-f]{24})$/i.exec(command)?.[1];
    const seller = await tx.telegramSeller.findFirst({
      where: {
        businessId,
        ...(code
          ? { code: digest(code), expires: { gt: new Date() } }
          : { chat }),
        member: {
          status: 'ACTIVE',
          user: { status: 'ACTIVE' },
          business: { status: 'ACTIVE' },
        },
      },
    });
    if (!seller)
      return {
        ...mainMenu,
        text: '🟣 Ordexa မှ ကြိုဆိုပါတယ်။\n\nဆိုင်ကို ရွေးပြီးပါပြီ။ ဝန်ထမ်းမီနူး သုံးဖို့ Ordexa ရဲ့ Orders → Telegram မှာ ဒီချတ်ကို ချိတ်ဆက်ပါ။',
      };
    const { memberId, messages } = seller;
    const where = { businessId_memberId: { businessId, memberId } };
    if (code) {
      await tx.telegramSeller.updateMany({
        where: { businessId, chat },
        data: { chat: null, messages: [] },
      });
      await tx.telegramSeller.update({
        where,
        data: { chat, code: null, expires: null, messages: [] },
      });
      return {
        ...mainMenu,
        text: mainMenu.text + '\n\n✅ ဆိုင်နဲ့ ချိတ်ဆက်ပြီးပါပြီ။',
      };
    }
    if (forwarded) return { text: 'အော်ဒါကောက်ဖို့ /start ကို နှိပ်ပါ။' };
    return this.sessions.handle(
      tx,
      businessId,
      memberId,
      chat,
      messages,
      text,
      updateId,
      callback,
    );
  }
}
