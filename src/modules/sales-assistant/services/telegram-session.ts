import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Prisma } from '../../../generated/prisma/client.js';
import {
  searchIntakeProducts,
  createTelegramProduct,
  matchIntakeProduct,
} from '../../products/index.js';
import {
  ORDER_INTAKE_PORT,
  type OrderIntakePort,
} from '../contracts/order-intake.port.js';

import { initializeStock } from '../../inventory/index.js';
import { recentOrders } from '../../orders/index.js';

export const mainMenu: SessionReply = {
  text: '🟣 Ordexa | ဆိုင်အကူ\n\nမင်္ဂလာပါ။ အော်ဒါကောက်ဖို့၊ ပစ္စည်းစာရင်းကြည့်ဖို့ အောက်က ခလုတ်ကို နှိပ်ပါ။',
  markup: {
    inline_keyboard: [
      [{ text: '🛍️ အော်ဒါကောက်မယ်', callback_data: 'menu:order' }],
      [
        { text: '🔍 ပစ္စည်းရှာမယ်', callback_data: 'menu:items' },
        { text: '➕ ပစ္စည်းထည့်မယ်', callback_data: 'menu:product' },
      ],
      [{ text: '📋 အော်ဒါစာရင်း', callback_data: 'menu:orders' }],
    ],
  },
};
const sessionSchema = z.object({
  version: z.literal(1),
  id: z.string().uuid(),
  expires: z.number(),
  step: z.enum([
    'name',
    'phone',
    'items',
    'address',
    'review',
    'browse',
    'quantity',
    'customName',
    'customPrice',
    'productName',
    'productPrice',
    'productStock',
  ]),
  choices: z
    .array(
      z.object({
        variantId: z.string(),
        sku: z.string(),
        description: z.string(),
        unitPriceMmk: z.string(),
      }),
    )
    .default([]),
  pending: z
    .object({
      variantId: z.string().nullable(),
      sku: z.string(),
      description: z.string(),
      unitPriceMmk: z.string(),
      isCustom: z.boolean(),
    })
    .optional(),
  name: z.string().default(''),
  phone: z.string().default(''),
  address: z.string().default(''),
  items: z
    .array(
      z.object({
        variantId: z.string().nullable(),
        sku: z.string(),
        description: z.string(),
        quantity: z.number().int().positive(),
        unitPriceMmk: z.string(),
        isCustom: z.boolean(),
      }),
    )
    .default([]),
});
type Session = z.infer<typeof sessionSchema>;
export type SessionReply = {
  text: string;
  markup?: { inline_keyboard: { text: string; callback_data: string }[][] };
  processed?: boolean;
};
const prompts = {
  browse: '🔍 ရှာချင်တဲ့ ပစ္စည်းအမည် ဒါမှမဟုတ် SKU ကို ရိုက်ပို့ပါ။',
  quantity: 'အရေအတွက် ရိုက်ပို့ပါ (1–10000)။',
  customName: 'စာရင်းထဲမှာ မရှိသေးတဲ့ ပစ္စည်းအမည်ကို ရိုက်ပို့ပါ။',
  customPrice: 'တစ်ခုဈေးကို ကျပ်ပြည့်နဲ့ ရိုက်ပို့ပါ။',
  productName: '📦 ပစ္စည်းအမည်ကို ရိုက်ပို့ပါ။',
  productPrice: 'ရောင်းဈေးကို ကျပ်ပြည့်နဲ့ ရိုက်ပို့ပါ။',
  productStock: 'လက်ရှိ ပစ္စည်းအရေအတွက်ကို ရိုက်ပို့ပါ (0–1000000)။',
  name: '👤 ဝယ်သူအမည်ကို ရိုက်ပို့ပါ။ ရပ်ချင်ရင် /cancel ကို နှိပ်ပါ။',
  phone: '📱 ဝယ်သူရဲ့ ဖုန်းနံပါတ်ကို ရိုက်ပို့ပါ။',
  items:
    'အမည် ဒါမှမဟုတ် SKU နဲ့ ပစ္စည်းရှာပါ။ SKU x အရေအတွက် ပုံစံနဲ့လည်း ပို့နိုင်ပါတယ်။ စာရင်းထဲမှာ မရှိရင် «အခြားပစ္စည်း» ကို နှိပ်ပါ။',
  address: '📍 ပို့ရမယ့်လိပ်စာကို ရိုက်ပို့ပါ။ ကျော်ချင်ရင် /skip ကို နှိပ်ပါ။',
  review: 'အော်ဒါအသေးစိတ်ကို စစ်ဆေးပါ။',
};
function review(s: Session): SessionReply {
  const total = s.items.reduce(
    (sum, i) => sum + BigInt(i.unitPriceMmk) * BigInt(i.quantity),
    0n,
  );
  return {
    text: [
      s.name,
      s.phone,
      `လိပ်စာ - ${s.address || 'မထည့်ထားပါ'}`,
      ...s.items.map(
        (i) =>
          `${i.description.slice(0, 80)} (${i.sku.slice(0, 80)}) x ${i.quantity} @ ${i.unitPriceMmk} MMK`,
      ),
      `စုစုပေါင်း ${total} MMK`,
      'ဒီအော်ဒါကို အတည်ပြုမလား။',
    ].join('\n'),
    markup: {
      inline_keyboard: [
        [
          { text: '✅ အတည်ပြု', callback_data: `order:confirm:${s.id}` },
          { text: '✏️ ပြင်မယ်', callback_data: `order:edit:${s.id}` },
          { text: '✖️ ပယ်ဖျက်', callback_data: `order:cancel:${s.id}` },
        ],
      ],
    },
  };
}

@Injectable()
export class TelegramSession {
  constructor(
    @Inject(ORDER_INTAKE_PORT) private readonly orders: OrderIntakePort,
  ) {}

  async handle(
    tx: Prisma.TransactionClient,
    businessId: string,
    memberId: string,
    chat: string,
    messages: string[],
    text: string,
    updateId: string,
    callback?: string,
  ): Promise<SessionReply> {
    // Versioned state uses the existing backend-only seller buffer; never a web draft.
    let s: Session | undefined;
    try {
      s = sessionSchema.parse(JSON.parse(messages[0] ?? 'null'));
    } catch {
      /* Legacy buffers are not intake sessions. */
    }
    const save = async (value?: Session) => {
      await tx.telegramSeller.update({
        where: { businessId_memberId: { businessId, memberId } },
        data: { messages: value ? [JSON.stringify(value)] : [] },
      });
    };
    if (s && s.expires < Date.now()) {
      s = undefined;
      await save();
    }
    if (/^\/start(?:@[a-z0-9_]+)?(?:\s+shop_[0-9a-f-]{36})?$/i.test(text)) {
      await save();
      return mainMenu;
    }
    if (callback?.startsWith('menu:')) {
      const scope = callback.split(':')[2];
      if (scope && scope !== businessId)
        return { text: 'This menu belongs to another shop. Send /start.' };
      callback = callback.split(':').slice(0, 2).join(':');
      if (callback === 'menu:orders') {
        const rows = await recentOrders(tx, businessId, true);
        return {
          text:
            rows.map((r) => r.id + ': ' + r.status).join('\n') ||
            'အော်ဒါ မရှိသေးပါ။',
        };
      }
      const step =
        callback === 'menu:order'
          ? 'name'
          : callback === 'menu:product'
            ? 'productName'
            : callback === 'menu:items'
              ? 'browse'
              : undefined;
      if (!step) return mainMenu;
      s = sessionSchema.parse({
        version: 1,
        id: randomUUID(),
        expires: Date.now() + 86400000,
        step,
      });
      await save(s);
      return { text: prompts[step] };
    }
    if (callback?.startsWith('item:')) {
      const [, action, id, index] = callback.split(':');
      if (!s || s.id !== id || s.step !== 'items')
        return { text: 'This item menu expired. Search again.' };
      if (action === 'done' && s.items.length) {
        s.step = 'address';
      } else if (action === 'custom') {
        s.step = 'customName';
      } else if (action === 'pick' && s.choices[Number(index)]) {
        s.pending = { ...s.choices[Number(index)], isCustom: false };
        s.step = 'quantity';
      } else return { text: prompts.items };
      await save(s);
      return { text: prompts[s.step] };
    }
    if (callback) {
      const match = /^order:(confirm|edit|cancel):([0-9a-f-]{36})$/.exec(
        callback,
      );
      if (!match || !s || s.step !== 'review' || match[2] !== s.id)
        return {
          text: 'This summary is no longer active. Send /start for a new order.',
        };
      if (match[1] === 'cancel') {
        await save();
        return { text: 'အော်ဒါကို ပယ်ဖျက်ပြီးပါပြီ။ ပြန်စဖို့ /start ကို နှိပ်ပါ။' };
      }
      if (match[1] === 'edit') {
        s.id = randomUUID();
        s.step = 'name';
        s.items = [];
        s.choices = [];
        s.pending = undefined;
        s.name = '';
        s.phone = '';
        s.address = '';
        await save(s);
        return { text: `Let’s edit the order. ${prompts.name}` };
      }
      const result = await this.orders.createConfirmedOrder(
        {
          businessId,
          idempotencyKey: `telegram:session:${s.id}`,
          source: 'TELEGRAM',
          telegramUpdateId: updateId,
          senderExternalId: chat,
          memberId,
          customer: {
            name: s.name,
            phone: s.phone,
            deliveryAddress: s.address,
          },
          items: s.items,
        },
        tx,
      );
      await save();
      return {
        text: `✅ အော်ဒါအတည်ပြုပြီးပါပြီ (${result.orderId})။ နောက်အော်ဒါအတွက် /start ကို နှိပ်ပါ။`,
        processed: true,
      };
    }
    if (/^\/cancel$|^Cancel$/i.test(text)) {
      await save();
      return { text: 'အော်ဒါကို ပယ်ဖျက်ပြီးပါပြီ။ ပြန်စဖို့ /start ကို နှိပ်ပါ။' };
    }
    if (/^\/(start|restart)(?:@[a-z0-9_]+)?$/i.test(text)) {
      s = sessionSchema.parse({
        version: 1,
        id: randomUUID(),
        expires: Date.now() + 86400000,
        step: 'name',
      });
      await save(s);
      return { text: prompts.name };
    }
    if (!s) return { text: '' };
    if (/^(hi|hello|hey|mingalabar)[!. ]*$/i.test(text))
      return {
        text:
          s.step === 'review'
            ? 'Use the buttons to confirm, edit or cancel.'
            : prompts[s.step],
      };
    if (s.step === 'review') return review(s);
    if (
      !text ||
      text.length > 1000 ||
      (text.startsWith('/') && !(text === '/skip' && s.step === 'address'))
    )
      return { text: prompts[s.step] };
    if (s.step === 'productName' || s.step === 'customName') {
      if (text.length > 120) return { text: 'Use at most 120 characters.' };
      s.pending = {
        variantId: null,
        sku: '',
        description: text,
        unitPriceMmk: '0',
        isCustom: true,
      };
      s.step = s.step === 'productName' ? 'productPrice' : 'customPrice';
    } else if (s.step === 'productPrice' || s.step === 'customPrice') {
      if (!/^[1-9][0-9]{0,11}$/.test(text)) return { text: prompts[s.step] };
      s.pending!.unitPriceMmk = text;
      s.step = s.step === 'productPrice' ? 'productStock' : 'quantity';
    } else if (s.step === 'productStock') {
      if (!/^\d{1,7}$/.test(text) || Number(text) > 1000000)
        return { text: prompts.productStock };
      const product = await createTelegramProduct(
        tx,
        businessId,
        s.id,
        s.pending!.description,
        s.pending!.unitPriceMmk,
      );
      await initializeStock(tx, businessId, memberId, product.id, Number(text));
      await save();
      return {
        text: '✅ ပစ္စည်းထည့်ပြီးပါပြီ။',
        markup: mainMenu.markup,
        processed: true,
      };
    } else if (s.step === 'quantity') {
      if (!/^\d{1,5}$/.test(text) || Number(text) < 1 || Number(text) > 10000)
        return { text: prompts.quantity };
      if (s.items.length >= 10)
        return { text: 'Maximum 10 items. Use /cancel to restart.' };
      s.items.push({ ...s.pending!, quantity: Number(text) });
      s.pending = undefined;
      s.step = 'items';
      await save(s);
      return {
        text: 'ပစ္စည်းထည့်ပြီးပါပြီ။ နောက်တစ်မျိုး ဆက်ရှာပါ၊ ဒါမှမဟုတ် «ရွေးပြီးပြီ» ကို နှိပ်ပါ။',
        markup: {
          inline_keyboard: [
            [{ text: '✅ ရွေးပြီးပြီ', callback_data: 'item:done:' + s.id }],
            [{ text: '➕ အခြားပစ္စည်း', callback_data: 'item:custom:' + s.id }],
          ],
        },
      };
    } else if (
      s.step === 'browse' ||
      (s.step === 'items' && !/\s+(?:x|\u00d7|qty\s*=)\s*\d+/i.test(text))
    ) {
      s.id = randomUUID();
      s.choices = await searchIntakeProducts(tx, businessId, text);
      await save(s);
      if (s.step === 'browse')
        return {
          text:
            s.choices
              .map((p) => p.description + ' - ' + p.unitPriceMmk + ' MMK')
              .join('\n') || 'No matches.',
        };
      return {
        text: 'ပစ္စည်းတစ်မျိုးကို ရွေးပါ။ ရှာဖွေစကားလုံး ပြောင်းပြီးလည်း ရှာနိုင်ပါတယ်။',
        markup: {
          inline_keyboard: [
            ...s.choices.map((p, i) => [
              {
                text: (p.description + ' ' + p.unitPriceMmk + ' MMK').slice(
                  0,
                  60,
                ),
                callback_data: 'item:pick:' + s!.id + ':' + i,
              },
            ]),
            [{ text: '➕ အခြားပစ္စည်း', callback_data: 'item:custom:' + s.id }],
            ...(s.items.length
              ? [[{ text: '✅ ရွေးပြီးပြီ', callback_data: 'item:done:' + s.id }]]
              : []),
          ],
        },
      };
    } else if (s.step === 'name') {
      if (text.length > 120)
        return {
          text: 'Please use a customer name of at most 120 characters.',
        };
      s.name = text;
      s.step = 'phone';
    } else if (s.step === 'phone') {
      const phone = text
        .replace(/[\u1040-\u1049]/g, (c) => String(c.charCodeAt(0) - 0x1040))
        .replace(/[ ()-]/g, '');
      if (!/^\+?[0-9]{7,15}$/.test(phone))
        return { text: 'Please enter a valid phone number (7–15 digits).' };
      s.phone = phone;
      s.step = 'items';
    } else if (s.step === 'items') {
      const lines = text.split(/\r?\n/).filter((line) => line.trim());
      if (!lines.length || lines.length > 10)
        return { text: 'Send between 1 and 10 item lines.' };
      const items: Session['items'] = [];
      for (const line of lines) {
        const match = /^(?:sku\s*=\s*)?(.+?)\s+(?:x|×|qty\s*=)\s*(\d+)$/i.exec(
          line.trim(),
        );
        const quantity = Number(match?.[2]);
        if (
          !match ||
          !Number.isSafeInteger(quantity) ||
          quantity < 1 ||
          quantity > 10000
        )
          return { text: prompts.items };
        const product = await matchIntakeProduct(
          tx,
          businessId,
          match[1].trim(),
        );
        if (!product || BigInt(product.unitPriceMmk) <= 0n)
          return {
            text: 'An item could not be matched uniquely to a priced product. Please resend all items using their SKUs.',
          };
        items.push({ ...product, quantity, isCustom: false });
      }
      if (s.items.length + items.length > 10)
        return { text: 'Maximum 10 items.' };
      s.items.push(...items);
      s.step = 'address';
    } else {
      s.address = text === '/skip' ? '' : text;
      s.step = 'review';
    }
    await save(s);
    return s.step === 'review'
      ? review(s)
      : {
          text: prompts[s.step],
          ...(s.step === 'items'
            ? {
                markup: {
                  inline_keyboard: [
                    [
                      {
                        text: '➕ အခြားပစ္စည်း',
                        callback_data: 'item:custom:' + s.id,
                      },
                    ],
                  ],
                },
              }
            : {}),
        };
  }
}
