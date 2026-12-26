import { describe, expect, it, vi } from 'vitest';
import type { OrderIntakePort } from '../../orders/index.js';
import { TelegramOrderIntakeService } from '../services/telegram-order-intake.service.js';

const businessId = '00000000-0000-4000-8000-000000000099';
const variantId = '00000000-0000-4000-8000-000000000077';
const receiptId = '00000000-0000-4000-8000-000000000088';

const confirmedPaste = [
  'Name: Test Buyer',
  'Phone: 0912345678',
  'Address: Yangon',
  `variantId=${variantId} qty=2`,
  'CONFIRM',
].join('\n');

function makePort() {
  return {
    createConfirmedOrder: vi.fn().mockResolvedValue({
      orderId: 'order-1',
      status: 'CONFIRMED',
      duplicate: false,
    }),
  } satisfies OrderIntakePort;
}

describe('TelegramOrderIntakeService', () => {
  it('ignores /start without creating an order', async () => {
    const port = makePort();
    const service = new TelegramOrderIntakeService(port);
    await expect(
      service.handleConfirmedPaste({
        businessId,
        senderId: '12345',
        text: '/start',
      }),
    ).resolves.toEqual({ ok: false, code: 'START' });
    expect(port.createConfirmedOrder).not.toHaveBeenCalled();
  });

  it('does not create an order without explicit confirmation', async () => {
    const port = makePort();
    const service = new TelegramOrderIntakeService(port);
    await expect(
      service.handleConfirmedPaste({
        businessId,
        senderId: '12345',
        text: confirmedPaste.replace('CONFIRM', ''),
      }),
    ).resolves.toEqual({ ok: false, code: 'AWAITING_CONFIRMATION' });
    expect(port.createConfirmedOrder).not.toHaveBeenCalled();
  });

  it('delegates confirmed paste using the webhook receipt ID as idempotency key', async () => {
    const port = makePort();
    const service = new TelegramOrderIntakeService(port);
    const result = await service.handleConfirmedPaste({
      businessId,
      senderId: '12345',
      text: confirmedPaste,
      idempotencyKey: `telegram:${receiptId}`,
      telegramUpdateId: '1001',
    });

    expect(result).toEqual({
      ok: true,
      orderId: 'order-1',
      status: 'CONFIRMED',
      duplicate: false,
    });
    expect(port.createConfirmedOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId,
        idempotencyKey: `telegram:${receiptId}`,
        source: 'TELEGRAM',
        telegramUpdateId: '1001',
        customer: {
          name: 'Test Buyer',
          phone: '0912345678',
          deliveryAddress: 'Yangon',
        },
        items: [
          expect.objectContaining({
            variantId,
            isCustom: false,
            quantity: 2,
          }),
        ],
      }),
      undefined,
    );
  });
});
