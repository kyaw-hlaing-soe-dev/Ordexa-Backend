import { ConflictException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TelegramConfigService, telegramWebhookSecretMatches } from '../telegram-config.service.js';

const businessId = '00000000-0000-4000-8000-000000000099';
const receiptId = '00000000-0000-4000-8000-000000000088';

afterEach(() => {
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_WEBHOOK_SECRET;
  delete process.env.TELEGRAM_BUSINESS_ID;
});

it('compares webhook secrets without accepting missing or differently sized values', () => {
  expect(telegramWebhookSecretMatches(undefined, 'secret')).toBe(false);
  expect(telegramWebhookSecretMatches('secret', undefined)).toBe(false);
  expect(telegramWebhookSecretMatches('secret', 'short')).toBe(false);
  expect(telegramWebhookSecretMatches('secret', 'secret')).toBe(true);
});

function setup(insertedCount: number, orderId: string | null = null) {
  process.env.TELEGRAM_BOT_TOKEN = 'test-token';
  process.env.TELEGRAM_WEBHOOK_SECRET = 'test-secret';
  process.env.TELEGRAM_BUSINESS_ID = businessId;
  const tx = {
    telegramWebhookReceipt: {
      createMany: vi.fn().mockResolvedValue({ count: insertedCount }),
      findUniqueOrThrow: vi.fn().mockResolvedValue({ id: receiptId }),
    },
    order: {
      findUnique: vi.fn().mockResolvedValue(orderId ? { id: orderId } : null),
    },
    $queryRaw: vi.fn().mockResolvedValue([]),
  };
  const db = {
    telegramConfiguration: {
      findUnique: vi.fn().mockResolvedValue({ enabled: true }),
    },
    $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const intake = {
    handleConfirmedPaste: vi.fn().mockResolvedValue({
      ok: true,
      orderId: 'order-1',
      status: 'CONFIRMED',
      duplicate: false,
    }),
  };
  const service = new TelegramConfigService(db as never, intake as never);
  return { service, db, tx, intake };
}

describe('TelegramConfigService.receiveWebhook', () => {
  it('claims the receipt and processes a confirmed update with the receipt id key', async () => {
    const { service, intake } = setup(1);
    const body = {
      update_id: 1001,
      message: {
        message_id: 1,
        chat: { id: 123 },
        from: { id: 123 },
        text: 'Name: Buyer\nPhone: 0912345678\nAddress: Yangon\nsku=BOOK qty=1\nCONFIRM',
      },
    };

    await expect(service.receiveWebhook(body)).resolves.toEqual({
      received: true,
      duplicate: false,
      processed: true,
      orderId: 'order-1',
    });
    expect(intake.handleConfirmedPaste).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId,
        idempotencyKey: `telegram:${receiptId}`,
        telegramUpdateId: '1001',
        senderId: '123',
      }),
      expect.anything(),
    );
  });

  it('reports processed true for duplicate redelivery of an already processed receipt', async () => {
    const { service, intake } = setup(0, 'order-1');
    await expect(
      service.receiveWebhook({ update_id: 1001, message: { text: 'hi' } }),
    ).resolves.toEqual({
      received: true,
      duplicate: true,
      processed: true,
      orderId: 'order-1',
    });
    expect(intake.handleConfirmedPaste).not.toHaveBeenCalled();
  });

  it('keeps the receipt but does not process non-order updates', async () => {
    const { service, intake } = setup(1);
    intake.handleConfirmedPaste.mockResolvedValue({ ok: false, code: 'NO_MESSAGE' });
    await expect(service.receiveWebhook({ update_id: 1002 })).resolves.toEqual({
      received: true,
      duplicate: false,
      processed: false,
    });
  });

  it('reports the START outcome so the controller can reply to /start', async () => {
    const { service, intake } = setup(1);
    intake.handleConfirmedPaste.mockResolvedValue({ ok: false, code: 'START' });
    await expect(
      service.receiveWebhookWithOutcome({
        update_id: 1003,
        message: { text: '/start' },
      }),
    ).resolves.toEqual({
      data: { received: true, duplicate: false, processed: false },
      outcome: 'START',
    });
  });

  it('maps insufficient stock to a stock rejection outcome', async () => {
    const { service, intake } = setup(1);
    intake.handleConfirmedPaste.mockRejectedValue(
      new ConflictException('Insufficient stock'),
    );
    await expect(
      service.receiveWebhookWithOutcome({ update_id: 1004 }),
    ).resolves.toEqual({
      data: { received: true, duplicate: false, processed: false },
      outcome: 'STOCK_REJECTED',
    });
  });
});
