import { expect, it, vi } from 'vitest';
import { TelegramLocal } from '../../src/modules/sales-assistant/services/telegram-local.js';

it('polls messages and callbacks, sends inline confirmation and advances the offset after handling', async () => {
  const update = { update_id: 111, message: { text: 'one item' } };
  const markup = {
    inline_keyboard: [
      [
        { text: 'Confirm Order', callback_data: 'order:confirm:fixture' },
        { text: 'Edit', callback_data: 'order:edit:fixture' },
        { text: 'Cancel', callback_data: 'order:cancel:fixture' },
      ],
    ],
  };
  const receive = vi.fn().mockResolvedValue({
    data: { received: true },
    reply: 'Review order',
    markup,
    chat: '123',
  });
  const bot = new TelegramLocal({ receive } as never);
  const requests: { method: string; body: Record<string, unknown> }[] = [];
  vi.stubEnv('TELEGRAM_POLLING', 'true');
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('TELEGRAM_BUSINESS_ID', 'fixture');
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'fixture');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const method = url.split('/').at(-1)!;
      if (typeof init.body !== 'string') throw new Error('Expected JSON');
      requests.push({
        method,
        body: JSON.parse(init.body) as Record<string, unknown>,
      });
      if (requests.length === 3) bot.onModuleDestroy();
      return Response.json({
        ok: true,
        result: method === 'sendMessage' ? {} : [update],
      });
    }),
  );
  try {
    bot.onModuleInit();
    await vi.waitFor(() => expect(requests).toHaveLength(3));
    expect(receive).toHaveBeenCalledExactlyOnceWith(update);
    expect(requests[1]).toMatchObject({
      method: 'sendMessage',
      body: {
        chat_id: '123',
        reply_markup: markup,
      },
    });
    expect(requests[2]).toMatchObject({
      method: 'getUpdates',
      body: { offset: 112, allowed_updates: ['message', 'callback_query'] },
    });
  } finally {
    bot.onModuleDestroy();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

it('checks the bot identity and rejects conflicting webhooks for polling', async () => {
  vi.stubEnv('TELEGRAM_POLLING', 'true');
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'fixture');
  try {
    const bot = new TelegramLocal({} as never);
    for (const url of ['', 'https://example.org/webhook']) {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValueOnce(
            Response.json({
              ok: true,
              result: { is_bot: true, username: 'test_ordexa_bot' },
            }),
          )
          .mockResolvedValueOnce(Response.json({ ok: true, result: { url } })),
      );
      expect(await bot.verify('shop')).toEqual(
        url
          ? { state: 'webhook_conflict', username: 'test_ordexa_bot' }
          : {
              state: 'polling_starting',
              username: 'test_ordexa_bot',
              pendingUpdates: 0,
            },
      );
    }
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
