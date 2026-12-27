import { expect, it, vi } from 'vitest';
import { TelegramLocal } from '../../src/modules/sales-assistant/services/telegram-local.js';

it('polls private messages locally, replies with the grouping controls and advances the offset after handling', async () => {
  const update = { update_id: 111, message: { text: 'one item' } };
  const receive = vi.fn().mockResolvedValue({
    data: { received: true },
    reply: '1 message',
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
        reply_markup: { keyboard: [[{ text: 'Done' }, { text: 'Cancel' }]] },
      },
    });
    expect(requests[2]).toMatchObject({
      method: 'getUpdates',
      body: { offset: 112 },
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
          ? { state: 'webhook_conflict' }
          : { state: 'verified', username: 'test_ordexa_bot' },
      );
    }
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
