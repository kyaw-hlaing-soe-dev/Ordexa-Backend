import {
  BadRequestException,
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

type Tx = Prisma.TransactionClient;
const updateSchema = z.object({
  update_id: z.int().nonnegative(),
  message: z.unknown().optional(),
});
const messageSchema = z.object({
  chat: z.object({ type: z.literal('private'), id: z.int().positive() }),
  from: z.object({
    id: z.int().positive(),
    is_bot: z.literal(false).optional(),
  }),
  text: z.string().optional(),
  caption: z.string().optional(),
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
// A development token exists only for this API process and its configured shop.
let sessionToken: string | undefined;
export function botToken() {
  return process.env.TELEGRAM_BOT_TOKEN || sessionToken;
}
export function acceptsLocalToken(shop: string) {
  return (
    polling() &&
    process.env.APP_ENV === 'development' &&
    process.env.TELEGRAM_BUSINESS_ID === shop &&
    !botToken()
  );
}
export function installLocalToken(shop: string, token: string) {
  if (!acceptsLocalToken(shop)) throw new ConflictException();
  sessionToken = token;
}
export function configured(shop: string) {
  return Boolean(
    botToken() &&
    (polling() || process.env.TELEGRAM_WEBHOOK_SECRET) &&
    process.env.TELEGRAM_BUSINESS_ID === shop,
  );
}
async function lock(tx: Tx, shop: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'telegram:' + shop},0))::text`;
}
async function enabled(tx: Tx, businessId: string) {
  return (
    configured(businessId) &&
    !!(await tx.telegramConfiguration.findUnique({ where: { businessId } }))
      ?.enabled
  );
}

@Injectable()
export class TelegramDrafts {
  constructor(@Inject(PrismaService) private db: PrismaService) {}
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
          select: { id: true, messages: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
          take: 50,
        }),
      };
    });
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
    const businessId = process.env.TELEGRAM_BUSINESS_ID;
    if (!businessId || !configured(businessId))
      throw new ServiceUnavailableException();
    const message = messageSchema.safeParse(parsed.data.message);
    return this.db.$transaction(async (tx) => {
      await lock(tx, businessId);
      if (!(await enabled(tx, businessId)))
        throw new ServiceUnavailableException();
      const receipt = await tx.telegramWebhookReceipt.createMany({
        data: [
          {
            businessId,
            updateId: BigInt(parsed.data.update_id),
            updateType: message.success ? 'message' : 'other',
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
        !message.success ||
        message.data.chat.id !== message.data.from.id
      )
        return { data };
      const chat = String(message.data.chat.id);
      const text = (message.data.text ?? message.data.caption ?? '').trim();
      const reply = await this.process(
        tx,
        businessId,
        chat,
        text,
        Boolean(message.data.forward_origin),
      );
      return { data, chat, reply };
    });
  }
  private async process(
    tx: Tx,
    businessId: string,
    chat: string,
    text: string,
    forwarded: boolean,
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
      return 'Open Orders → Telegram in Ordexa and send a new pairing command. / အော်ဒါများမှ ချိတ်ဆက်ကုဒ်အသစ် ယူပါ။';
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
      return 'Connected. Forward messages and tap Done. / ချိတ်ဆက်ပြီးပါပြီ။ စာပို့ပြီး Done နှိပ်ပါ။';
    }
    if (/^\/cancel$|^Cancel$/i.test(command)) {
      await tx.telegramSeller.update({ where, data: { messages: [] } });
      return 'Batch cleared. / စာများရှင်းပြီးပါပြီ။';
    }
    if (/^\/done$|^Done$/i.test(command)) {
      if (!messages.length) return 'Forward a message first. / စာအရင်ပို့ပါ။';
      const draft = await tx.telegramDraft.create({
        data: { businessId, memberId, messages },
      });
      await tx.telegramSeller.update({ where, data: { messages: [] } });
      return (
        'Draft #' +
        draft.id.slice(0, 8) +
        ' · Review in Orders / အော်ဒါများတွင် စစ်ဆေးပါ။'
      );
    }
    if (!text || command.startsWith('/'))
      return 'Forward text or captions, then tap Done. / စာပို့ပြီး Done နှိပ်ပါ။';
    if (messages.length >= 20 || messages.join('').length + text.length > 12000)
      return 'Batch full. Tap Done or Cancel. / Done သို့မဟုတ် Cancel နှိပ်ပါ။';
    await tx.telegramSeller.update({
      where,
      data: { messages: { push: text } },
    });
    return String(messages.length + 1) + ' message(s) / စောင် · Done / Cancel';
  }
}
