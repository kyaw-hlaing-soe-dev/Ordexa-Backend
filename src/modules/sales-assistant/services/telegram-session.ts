import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Prisma } from '../../../generated/prisma/client.js';
import { matchIntakeProduct } from '../../products/index.js';
import {
  ORDER_INTAKE_PORT,
  type OrderIntakePort,
} from '../contracts/order-intake.port.js';

const sessionSchema = z.object({
  version: z.literal(1),
  id: z.string().uuid(),
  expires: z.number(),
  step: z.enum(['name', 'phone', 'items', 'address', 'review']),
  name: z.string().default(''),
  phone: z.string().default(''),
  address: z.string().default(''),
  items: z
    .array(
      z.object({
        variantId: z.string(),
        sku: z.string(),
        description: z.string(),
        quantity: z.number().int().positive(),
        unitPriceMmk: z.string(),
        isCustom: z.literal(false),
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
  name: 'What is the customer name? (/cancel to stop)',
  phone: 'What is the customer phone number?',
  items:
    'Send items, one per line: SKU or product name x quantity (for example BOOK-BLUE x 2).',
  address: 'Send the delivery address, or /skip to leave it blank.',
  review: 'Review the order below.',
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
      `Address: ${s.address || 'Not provided'}`,
      ...s.items.map(
        (i) =>
          `${i.description.slice(0, 80)} (${i.sku.slice(0, 80)}) x ${i.quantity} @ ${i.unitPriceMmk} MMK`,
      ),
      `Total: ${total} MMK`,
      'Confirm this order?',
    ].join('\n'),
    markup: {
      inline_keyboard: [
        [
          { text: 'Confirm Order', callback_data: `order:confirm:${s.id}` },
          { text: 'Edit', callback_data: `order:edit:${s.id}` },
          { text: 'Cancel', callback_data: `order:cancel:${s.id}` },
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
        return { text: 'Order cancelled. Send /start to begin again.' };
      }
      if (match[1] === 'edit') {
        s.id = randomUUID();
        s.step = 'name';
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
        text: `Order confirmed (${result.orderId}). Send /start for another order.`,
        processed: true,
      };
    }
    if (/^\/cancel$|^Cancel$/i.test(text)) {
      await save();
      return { text: 'Order cancelled. Send /start to begin again.' };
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
    if (s.step === 'name') {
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
      s.items = items;
      s.step = 'address';
    } else {
      s.address = text === '/skip' ? '' : text;
      s.step = 'review';
    }
    await save(s);
    return s.step === 'review' ? review(s) : { text: prompts[s.step] };
  }
}
