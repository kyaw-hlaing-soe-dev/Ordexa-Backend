import type { Prisma } from '../../../generated/prisma/client.js';

export const ORDER_INTAKE_PORT = Symbol('ORDER_INTAKE_PORT');

/**
 * Contract for Telegram/social order intake.
 *
 * Orders owns the concrete implementation: idempotent CONFIRMED order creation,
 * order history/events and stock deduction through Inventory's write contract in
 * one transaction. Sales Assistant supplies parsed customer/items and a stable
 * idempotency key anchored to a receipt or durable intake session identity.
 */
export type OrderIntakeItem = {
  variantId: string | null;
  sku?: string;
  isCustom: boolean;
  description: string;
  quantity: number;
  unitPriceMmk?: string;
};

export type CreateConfirmedOrderIntakeInput = {
  businessId: string;
  /** Stable per checkout, e.g. `telegram:session:<session-uuid>`. */
  idempotencyKey: string;
  source: 'TELEGRAM';
  telegramUpdateId?: string;
  senderExternalId: string;
  memberId?: string;
  customer: {
    name: string;
    phone: string;
    deliveryAddress: string;
  };
  items: OrderIntakeItem[];
  notes?: string;
};

export type CreateConfirmedOrderIntakeResult = {
  orderId: string;
  status: 'CONFIRMED';
  duplicate: boolean;
};

export interface OrderIntakePort {
  createConfirmedOrder(
    input: CreateConfirmedOrderIntakeInput,
    tx?: Prisma.TransactionClient,
  ): Promise<CreateConfirmedOrderIntakeResult>;
}
