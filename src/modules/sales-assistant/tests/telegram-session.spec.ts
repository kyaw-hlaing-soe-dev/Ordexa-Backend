import { describe, expect, it, vi } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { TelegramSession } from '../services/telegram-session.js';
import { TelegramDrafts } from '../services/telegram-drafts.js';
import { TelegramLocal } from '../services/telegram-local.js';

function fixture() {
  let messages: string[] = [];
  const createConfirmedOrder = vi.fn().mockResolvedValue({
    orderId: 'order-1',
    status: 'CONFIRMED',
    duplicate: false,
  });
  const tx = {
    $queryRaw: vi.fn(),
    telegramConfiguration: {
      findUnique: vi.fn().mockResolvedValue({ enabled: true }),
    },
    telegramWebhookReceipt: {
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    telegramSeller: {
      findFirst: vi.fn(async () => ({ memberId: 'member', messages })),
      update: vi.fn(async (input) => {
        messages = input.data.messages;
      }),
    },
    telegramDraft: { create: vi.fn() },
    productVariant: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'variant',
          sku: 'BOOK',
          price: 1500n,
          label: 'Blue',
          product: { name: 'Book' },
        },
      ]),
    },
  };
  const sessions = new TelegramSession({ createConfirmedOrder });
  const db = {
    $transaction: vi.fn(async (fn) => {
      const before = [...messages];
      try {
        return await fn(tx);
      } catch (error) {
        messages = before;
        throw error;
      }
    }),
  };
  const drafts = new TelegramDrafts(db as never, sessions);
  let id = 0;
  const send = (text: string, callback?: string) =>
    sessions.handle(
      tx as never,
      'shop',
      'member',
      '123',
      messages,
      text,
      String(++id),
      callback,
    );
  const review = async () => {
    for (const text of ['/start', 'Test Buyer', '0912345678', 'BOOK x 2'])
      await send(text);
    return send('/skip');
  };
  return {
    tx,
    db,
    drafts,
    send,
    review,
    createConfirmedOrder,
    state: () => messages,
  };
}

describe('guided Telegram intake', () => {
  it('ignores greetings and fragments without a session and never makes raw drafts', async () => {
    const f = fixture();
    for (const text of ['Hi', 'two books', 'CONFIRM', '/skip'])
      expect((await f.send(text)).text).toBe('');
    expect(f.state()).toEqual([]);
    expect(f.createConfirmedOrder).not.toHaveBeenCalled();
    expect(f.tx.telegramDraft.create).not.toHaveBeenCalled();
  });
  it('validates name, phone and every item before a priced inline summary', async () => {
    const f = fixture();
    await f.send('/start');
    await f.send('Hi');
    expect(JSON.parse(f.state()[0]).step).toBe('name');
    await f.send('Buyer');
    await f.send('invalid');
    expect(JSON.parse(f.state()[0]).step).toBe('phone');
    await f.send('0912345678');
    await f.send('BOOK x 2\nunknown');
    expect(JSON.parse(f.state()[0]).step).toBe('items');
    await f.send('sku=BOOK qty=2');
    const reply = await f.send('Yangon');
    expect(reply.text).toContain('Total: 3000 MMK');
    expect(reply.text).toContain('Address: Yangon');
    expect(reply.markup?.inline_keyboard[0].map((b) => b.text)).toEqual([
      'Confirm Order',
      'Edit',
      'Cancel',
    ]);
    expect(f.createConfirmedOrder).not.toHaveBeenCalled();
  });
  it('confirms once with a session key and clears personal intake data', async () => {
    const f = fixture();
    const r = await f.review();
    const button = r.markup!.inline_keyboard[0][0].callback_data;
    const sessionId = JSON.parse(f.state()[0]).id;
    expect((await f.send('', button)).processed).toBe(true);
    expect(f.createConfirmedOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: `telegram:session:${sessionId}`,
        customer: {
          name: 'Test Buyer',
          phone: '0912345678',
          deliveryAddress: '',
        },
        items: [expect.objectContaining({ quantity: 2, unitPriceMmk: '1500' })],
      }),
      f.tx,
    );
    await f.send('', button);
    expect(f.createConfirmedOrder).toHaveBeenCalledTimes(1);
    expect(f.state()).toEqual([]);
  });
  it('invalidates old buttons on edit, restart and cancellation', async () => {
    const f = fixture();
    const r = await f.review();
    const buttons = r.markup!.inline_keyboard[0];
    await f.send('', buttons[1].callback_data);
    await f.send('', buttons[0].callback_data);
    expect(JSON.parse(f.state()[0]).step).toBe('name');
    await f.send('/restart');
    await f.send('', buttons[2].callback_data);
    expect(f.state()).toHaveLength(1);
    await f.send('/cancel');
    expect(f.state()).toEqual([]);
    expect(f.createConfirmedOrder).not.toHaveBeenCalled();
  });
  it('rejects unknown/ambiguous catalog matches and expired summaries', async () => {
    const f = fixture();
    await f.review();
    const state = JSON.parse(f.state()[0]);
    state.expires = 0;
    await f.tx.telegramSeller.update({
      data: { messages: [JSON.stringify(state)] },
    });
    expect((await f.send('', `order:confirm:${state.id}`)).text).toContain(
      'no longer active',
    );
    await f.send('/restart');
    await f.send('Buyer');
    await f.send('0912345678');
    f.tx.productVariant.findMany.mockResolvedValue([]);
    expect((await f.send('unknown x 2')).text).toContain(
      'could not be matched',
    );
    expect(f.createConfirmedOrder).not.toHaveBeenCalled();
  });
});

describe('shared webhook/polling dispatch', () => {
  it('keeps the session after an order failure and retries with the same key', async () => {
    vi.stubEnv('TELEGRAM_BUSINESS_ID', 'shop');
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'backend-token');
    vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 'backend-secret');
    try {
      const f = fixture();
      const r = await f.review();
      const before = [...f.state()];
      const callback = {
        update_id: 100,
        callback_query: {
          id: 'cb',
          data: r.markup!.inline_keyboard[0][0].callback_data,
          from: { id: 123 },
          message: { chat: { id: 123, type: 'private' } },
        },
      };
      f.createConfirmedOrder.mockRejectedValueOnce(
        new ConflictException('Insufficient stock'),
      );
      expect((await f.drafts.receive(callback)).data.processed).toBe(false);
      expect(f.state()).toEqual(before);
      expect(
        (await f.drafts.receive({ ...callback, update_id: 101 })).data
          .processed,
      ).toBe(true);
      expect(f.createConfirmedOrder.mock.calls[0][0].idempotencyKey).toBe(
        f.createConfirmedOrder.mock.calls[1][0].idempotencyKey,
      );
      expect(f.state()).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it('does not let an unpaired or revoked chat enter the session flow', async () => {
    vi.stubEnv('TELEGRAM_BUSINESS_ID', 'shop');
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'backend-token');
    vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 'backend-secret');
    try {
      const f = fixture();
      f.tx.telegramSeller.findFirst.mockResolvedValue(null as never);
      await f.drafts.receive({
        update_id: 1,
        message: {
          chat: { id: 123, type: 'private' },
          from: { id: 123 },
          text: '/start',
        },
      });
      expect(f.tx.telegramSeller.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            businessId: 'shop',
            chat: '123',
            member: expect.objectContaining({ status: 'ACTIVE' }),
          }),
        }),
      );
      expect(f.state()).toEqual([]);
      expect(f.createConfirmedOrder).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it('deduplicates receipts and rejects callbacks from another private chat', async () => {
    vi.stubEnv('TELEGRAM_BUSINESS_ID', 'shop');
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'backend-token');
    vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 'backend-secret');
    try {
      const f = fixture();
      const payload = {
        update_id: 1,
        message: {
          chat: { id: 123, type: 'private' },
          from: { id: 123 },
          text: '/start',
        },
      };
      await f.drafts.receive(payload);
      expect(JSON.parse(f.state()[0]).step).toBe('name');
      f.tx.telegramWebhookReceipt.createMany.mockResolvedValue({ count: 0 });
      expect((await f.drafts.receive(payload)).data.duplicate).toBe(true);
      expect(f.tx.telegramSeller.update).toHaveBeenCalledTimes(1);
      f.tx.telegramWebhookReceipt.createMany.mockResolvedValue({ count: 1 });
      await f.drafts.receive({
        update_id: 2,
        callback_query: {
          id: 'cb',
          data: 'order:confirm:any',
          from: { id: 999 },
          message: { chat: { id: 123, type: 'private' } },
        },
      });
      expect(f.tx.telegramSeller.update).toHaveBeenCalledTimes(1);
      expect(f.createConfirmedOrder).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it('sends inline buttons and acknowledges callback queries after receive commits', async () => {
    const f = fixture();
    const r = await f.review();
    const receive = vi.fn().mockResolvedValue({
      data: { processed: false },
      chat: '123',
      reply: r.text,
      markup: r.markup,
      callbackId: 'cb',
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, result: true }),
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'backend-only');
    try {
      await new TelegramLocal({ receive } as never).dispatch({});
      expect(fetchMock.mock.calls[0][0]).toContain('/answerCallbackQuery');
      expect(JSON.parse(fetchMock.mock.calls[1][1].body).reply_markup).toEqual(
        r.markup,
      );
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});
