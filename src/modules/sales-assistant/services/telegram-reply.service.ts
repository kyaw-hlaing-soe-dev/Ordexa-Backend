import { Injectable, Logger } from '@nestjs/common';

export type TelegramReplyOutcome =
  | 'START'
  | 'NO_MESSAGE'
  | 'AWAITING_CONFIRMATION'
  | 'INVALID_CUSTOMER_PASTE'
  | 'NO_ITEMS_PARSED'
  | 'ORDER_CONFIRMED'
  | 'DUPLICATE'
  | 'STOCK_REJECTED'
  | 'INVALID_ORDER'
  | 'UNAVAILABLE';

const START_TEXT = [
  'Welcome to Ordexa! / မင်္ဂလာပါ Ordexa မှ ကြိုဆိုပါတယ်။',
  '',
  'To place an order, send:',
  'Name: ...',
  'Phone: ...',
  'Address: ...',
  'sku=BOOK-BLUE qty=2',
  'CONFIRM',
  '',
  'အော်ဒါတင်ရန် အထက်ပါပုံစံအတိုင်း ပို့ပါ။',
].join('\n');

function replyText(outcome: TelegramReplyOutcome, orderId?: string): string {
  switch (outcome) {
    case 'START':
      return START_TEXT;
    case 'AWAITING_CONFIRMATION':
      return 'Reply with CONFIRM to place this order. / အော်ဒါအတည်ပြုရန် CONFIRM ဟု ပြန်ပို့ပါ။';
    case 'INVALID_CUSTOMER_PASTE':
      return 'Please include Name, Phone and Address. / အမည်၊ ဖုန်းနံပါတ်နှင့် လိပ်စာ ထည့်ပါ။';
    case 'NO_ITEMS_PARSED':
      return 'Please add an item line such as sku=BOOK-BLUE qty=2. / ကုန်ပစ္စည်းစာကြောင်း ထည့်ပါ။';
    case 'ORDER_CONFIRMED':
      return `Order confirmed${orderId ? ` (${orderId.slice(0, 8)})` : ''}. Stock has been updated. / အော်ဒါအတည်ပြုပြီး စတော့အား ပြင်ဆင်ပြီးပါပြီ။`;
    case 'DUPLICATE':
      return 'This order was already confirmed. / ဒီအော်ဒါကို အတည်ပြုပြီးသား ဖြစ်ပါတယ်။';
    case 'STOCK_REJECTED':
      return 'Insufficient stock for one or more items. Please reduce the quantity. / စတော့မလုံလောက်ပါ။ အရေအတွက် လျှော့ပါ။';
    case 'INVALID_ORDER':
      return 'Could not process the order. Please check the SKU and quantity. / အော်ဒါပြန်စစ်ပါ။';
    case 'UNAVAILABLE':
      return 'Order intake is temporarily unavailable. Please try again later. / နည်းနည်းနောက်မှ ထပ်ကြိုးစားပါ။';
    case 'NO_MESSAGE':
      return '';
  }
}

/**
 * User-facing Telegram replies for intake outcomes.
 *
 * Runs AFTER the webhook DB transaction commits (external call outside tx).
 * Errors are swallowed so Telegram still gets 202 and delivery is never blocked.
 * Never logs customer data, chat content or the bot token.
 */
@Injectable()
export class TelegramReplyService {
  private readonly logger = new Logger(TelegramReplyService.name);

  async replyToUpdate(
    body: unknown,
    outcome: TelegramReplyOutcome,
    orderId?: string,
  ): Promise<void> {
    const text = replyText(outcome, orderId);
    if (!text) return;
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    if (!token) {
      this.logger.warn('Telegram reply skipped: TELEGRAM_BOT_TOKEN is missing');
      return;
    }
    const chatId = extractChatId(body);
    if (chatId === null) return;

    try {
      const response = await fetch(
        `https://api.telegram.org/bot${token}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text }),
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!response.ok)
        this.logger.warn(`Telegram reply failed with HTTP ${response.status}`);
    } catch {
      this.logger.warn('Telegram reply could not reach Telegram');
    }
  }
}

export function extractChatId(body: unknown): string | number | null {
  if (!body || typeof body !== 'object') return null;
  const update = body as Record<string, unknown>;
  const candidates = [
    (update['message'] as Record<string, unknown> | undefined)?.['chat'],
    (update['edited_message'] as Record<string, unknown> | undefined)?.['chat'],
    (update['channel_post'] as Record<string, unknown> | undefined)?.['chat'],
    (
      (update['callback_query'] as Record<string, unknown> | undefined)?.[
        'message'
      ] as Record<string, unknown> | undefined
    )?.['chat'],
  ];
  for (const chat of candidates) {
    if (!chat || typeof chat !== 'object') continue;
    const id = (chat as Record<string, unknown>)['id'];
    if (typeof id === 'number' && Number.isSafeInteger(id)) return id;
    if (typeof id === 'string' && /^-?\d+$/.test(id)) return id;
  }
  return null;
}
