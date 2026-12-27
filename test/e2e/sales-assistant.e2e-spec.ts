import { expect, it, vi } from 'vitest';
import { TelegramLocal } from '../../src/modules/sales-assistant/services/telegram-local.js';

it('polls private messages locally, replies with the grouping controls and advances the offset after handling', async () => {
  const update = { update_id: 111, message: { text: 'one item' } };
  const receive = vi
    .fn()
    .mockResolvedValue({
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
      requests.push({
        method,
        body: JSON.parse(String(init.body)) as Record<string, unknown>,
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
