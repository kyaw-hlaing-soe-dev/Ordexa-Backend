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
      updateMany: vi.fn(),
      findFirst: vi.fn().mockResolvedValue(null),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    telegramChat: {
      findUnique: vi.fn().mockResolvedValue({
        businessId: '00000000-0000-4000-8000-000000000099',
      }),
      upsert: vi.fn(),
    },
    telegramSeller: {
      updateMany: vi.fn(),
      findFirst: vi.fn(async () => ({ memberId: 'member', messages })),
      update: vi.fn(async (input) => {
        messages = input.data.messages;
      }),
    },
    telegramDraft: { create: vi.fn() },
    warehouse: { findFirst: vi.fn().mockResolvedValue({ id: 'warehouse' }) },
    inventory: {
      upsert: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    stockMovement: { create: vi.fn() },
    productVariant: {
      findFirst: vi.fn().mockResolvedValue({ id: 'variant' }),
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
      '00000000-0000-4000-8000-000000000099',
      'member',
      '123',
      messages,
      text,
      String(++id),
      callback,
    );
  const review = async () => {
    for (const text of ['/restart', 'Test Buyer', '0912345678', 'BOOK x 2'])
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
    await f.send('', 'menu:order');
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
    expect(reply.text).toContain('စုစုပေါင်း 3000 MMK');
    expect(reply.text).toContain('လိပ်စာ - Yangon');
    expect(reply.markup?.inline_keyboard[0].map((b) => b.text)).toEqual([
      '✅ အတည်ပြု',
      '✏️ ပြင်မယ်',
      '✖️ ပယ်ဖျက်',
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
    vi.stubEnv('TELEGRAM_BUSINESS_ID', '00000000-0000-4000-8000-000000000099');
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
    vi.stubEnv('TELEGRAM_BUSINESS_ID', '00000000-0000-4000-8000-000000000099');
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
            businessId: '00000000-0000-4000-8000-000000000099',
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
    vi.stubEnv('TELEGRAM_BUSINESS_ID', '00000000-0000-4000-8000-000000000099');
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
      expect(f.state()).toEqual([]);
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

describe('multi-tenant menu and item flows', () => {
  it('opens a menu on start without collecting customer data', async () => {
    const f = fixture();
    const r = await f.send('/start');
    expect(r.text).toContain('🟣 Ordexa');
    expect(r.markup?.inline_keyboard.map((row) => row.length)).toEqual([
      1, 2, 1,
    ]);
    expect(
      r.markup!.inline_keyboard.flat().map((b) => b.callback_data),
    ).toEqual([
      'menu:order',
      'menu:items',
      'menu:product',
      'menu:orders',
      'menu:forward',
    ]);
    await f.send('Hi');
    expect(f.state()).toEqual([]);
    expect(f.createConfirmedOrder).not.toHaveBeenCalled();
  });
  it('searches one character, picks a quoted item and adds a custom line', async () => {
    const f = fixture();
    await f.send('', 'menu:order');
    await f.send('Buyer');
    await f.send('0912345678');
    const results = await f.send('b');
    expect(f.tx.productVariant.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          businessId: '00000000-0000-4000-8000-000000000099',
          OR: expect.any(Array),
        }),
        take: 8,
      }),
    );
    await f.send('', results.markup!.inline_keyboard[0][0].callback_data);
    await f.send('0');
    expect(JSON.parse(f.state()[0]).step).toBe('quantity');
    const added = await f.send('2');
    await f.send('', added.markup!.inline_keyboard[1][0].callback_data);
    await f.send('Gift wrap');
    await f.send('-1');
    expect(JSON.parse(f.state()[0]).step).toBe('customPrice');
    await f.send('500');
    const custom = await f.send('1');
    await f.send('', custom.markup!.inline_keyboard[0][0].callback_data);
    const summary = await f.send('/skip');
    expect(summary.text).toContain('စုစုပေါင်း 3500 MMK');
    await f.send('', summary.markup!.inline_keyboard[0][0].callback_data);
    expect(f.createConfirmedOrder.mock.calls[0][0].items[1]).toMatchObject({
      variantId: null,
      isCustom: true,
      description: 'Gift wrap',
      unitPriceMmk: '500',
      quantity: 1,
    });
  });
  it('adds a catalog product only after valid name, price and stock', async () => {
    const f = fixture();
    Object.assign(f.tx, {
      product: { create: vi.fn().mockResolvedValue({ id: 'product' }) },
    });
    Object.assign(f.tx.productVariant, {
      create: vi.fn().mockResolvedValue({ id: 'variant' }),
    });
    await f.send('', 'menu:product');
    await f.send('Notebook');
    await f.send('1000');
    await f.send('-2');
    expect(JSON.parse(f.state()[0]).step).toBe('productStock');
    expect((await f.send('0')).processed).toBe(true);
    expect(f.state()).toEqual([]);
    expect(f.createConfirmedOrder).not.toHaveBeenCalled();
  });
  it('rejects a stale item button after starting a different flow', async () => {
    const f = fixture();
    await f.send('', 'menu:order');
    await f.send('Buyer');
    await f.send('0912345678');
    const r = await f.send('b');
    await f.send('', 'menu:product');
    expect(
      (await f.send('', r.markup!.inline_keyboard[0][0].callback_data)).text,
    ).toContain('expired');
    expect(JSON.parse(f.state()[0]).step).toBe('productName');
  });
  it('routes deep links by shop and retains the selected shop without the legacy env', async () => {
    vi.stubEnv('TELEGRAM_BUSINESS_ID', '');
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'server');
    vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 'secret');
    try {
      const f = fixture();
      const shop = '00000000-0000-4000-8000-000000000098';
      const r = await f.drafts.receive({
        update_id: 200,
        message: {
          chat: { id: 123, type: 'private' },
          from: { id: 123 },
          text: '/start shop_' + shop,
        },
      });
      expect(r.data.received).toBe(true);
      expect(f.tx.telegramChat.upsert).toHaveBeenCalledWith({
        where: { chat: '123' },
        create: { chat: '123', businessId: shop },
        update: { businessId: shop },
      });
      expect(f.tx.telegramSeller.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ businessId: shop, chat: '123' }),
        }),
      );
      expect(f.state()).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it('replays a durable reply without running the order flow again', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'server');
    vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 'secret');
    try {
      const f = fixture();
      f.tx.telegramWebhookReceipt.findFirst.mockResolvedValue({
        id: 'receipt',
        reply: { chat: '123', text: 'Order confirmed', processed: true },
      } as never);
      const r = await f.drafts.receive({
        update_id: 200,
        message: {
          chat: { id: 123, type: 'private' },
          from: { id: 123 },
          text: 'Hi',
        },
      });
      expect(r.data).toEqual({
        received: true,
        duplicate: true,
        processed: true,
      });
      expect(r.reply).toBe('Order confirmed');
      expect(f.createConfirmedOrder).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

it('records positive product opening stock through Inventory once', async () => {
  const f = fixture();
  Object.assign(f.tx, {
    product: { create: vi.fn().mockResolvedValue({ id: 'product' }) },
  });
  Object.assign(f.tx.productVariant, {
    create: vi.fn().mockResolvedValue({ id: 'variant' }),
  });
  await f.send('', 'menu:product');
  await f.send('Pen');
  await f.send('100');
  await f.send('3');
  await f.send('3');
  expect(f.tx.stockMovement.create).toHaveBeenCalledTimes(1);
  expect(f.tx.stockMovement.create).toHaveBeenCalledWith({
    data: expect.objectContaining({
      businessId: '00000000-0000-4000-8000-000000000099',
      memberId: 'member',
      variantId: 'variant',
      delta: 3,
      reason: 'Telegram opening stock',
    }),
  });
});
it('does not use an old shop menu in the selected shop', async () => {
  const f = fixture();
  expect(
    (await f.send('', 'menu:product:00000000-0000-4000-8000-000000000098'))
      .text,
  ).toContain('another shop');
  expect(f.state()).toEqual([]);
});
