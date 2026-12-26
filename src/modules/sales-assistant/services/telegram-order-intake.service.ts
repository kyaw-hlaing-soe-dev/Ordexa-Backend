import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client.js';
import {
  ORDER_INTAKE_PORT,
  type CreateConfirmedOrderIntakeResult,
  type OrderIntakeItem,
  type OrderIntakePort,
} from '../contracts/order-intake.port.js';
import {
  parsePastedCustomer,
  telegramPasteKey,
} from './telegram-customer.service.js';

export type TelegramOrderIntakeCommand = {
  businessId: string;
  senderId: string;
  text: string;
  /** Explicit confirmation from the upstream bot flow. */
  confirmed?: boolean;
  /** Derived from the telegram_webhook_receipts row ID when called from a webhook. */
  idempotencyKey?: string;
  telegramUpdateId?: string;
};

export type TelegramIntakeResult =
  | {
      ok: false;
      code:
        | 'START'
        | 'NO_MESSAGE'
        | 'AWAITING_CONFIRMATION'
        | 'INVALID_CUSTOMER_PASTE'
        | 'NO_ITEMS_PARSED';
    }
  | ({ ok: true } & CreateConfirmedOrderIntakeResult);

const CONFIRM_LINE =
  /^(?:\/confirm|confirm(?:ed)?|ยืนยัน(?:ออเดอร์)?)$/iu;
const VARIANT_LINE = /variantId\s*[:=]\s*([0-9a-f-]{36})/i;
const SKU_LINE = /sku\s*[:=]\s*([A-Za-z0-9._-]+)/i;
const QTY_LINE = /qty\s*[:=]\s*(\d+)/i;

/** Deterministic parsing of pre-parsed Telegram text; order writes stay in Orders. */
export function parseOrderItems(text: string): OrderIntakeItem[] {
  const items: OrderIntakeItem[] = [];
  for (const line of text.split(/\r?\n/)) {
    const variantId = VARIANT_LINE.exec(line)?.[1];
    const sku = SKU_LINE.exec(line)?.[1];
    const quantity = Number(QTY_LINE.exec(line)?.[1]);
    if ((!variantId && !sku) || !Number.isInteger(quantity) || quantity <= 0)
      continue;
    items.push({
      variantId: variantId ?? null,
      sku,
      isCustom: false,
      description: '',
      quantity,
    });
  }
  return items;
}

@Injectable()
export class TelegramOrderIntakeService {
  constructor(
    @Inject(ORDER_INTAKE_PORT) private readonly orders: OrderIntakePort,
  ) {}

  async handleConfirmedPaste(
    command: TelegramOrderIntakeCommand,
    tx?: Prisma.TransactionClient,
  ): Promise<TelegramIntakeResult> {
    const text = (command.text ?? '').trim();
    if (/^\/start(?:\s|$)/i.test(text)) return { ok: false, code: 'START' };
    if (!text) return { ok: false, code: 'NO_MESSAGE' };

    const confirmed =
      command.confirmed === true ||
      text
        .split(/\r?\n/)
        .some((line) => CONFIRM_LINE.test(line.trim()));
    if (!confirmed) return { ok: false, code: 'AWAITING_CONFIRMATION' };

    const customer = parsePastedCustomer(text);
    if (!customer) return { ok: false, code: 'INVALID_CUSTOMER_PASTE' };

    const items = parseOrderItems(text);
    if (!items.length) return { ok: false, code: 'NO_ITEMS_PARSED' };

    const idempotencyKey =
      command.idempotencyKey ??
      telegramPasteKey(command.businessId, command.senderId, text);

    const created = await this.orders.createConfirmedOrder(
      {
        businessId: command.businessId,
        idempotencyKey,
        source: 'TELEGRAM',
        telegramUpdateId: command.telegramUpdateId,
        senderExternalId: command.senderId,
        customer: {
          name: customer.customerName,
          phone: customer.phone,
          deliveryAddress: customer.deliveryAddress,
        },
        items,
      },
      tx,
    );
    return { ok: true, ...created };
  }
}
