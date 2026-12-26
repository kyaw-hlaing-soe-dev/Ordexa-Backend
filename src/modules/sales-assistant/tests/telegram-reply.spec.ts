import { afterEach, describe, expect, it, vi } from 'vitest';
import { TelegramReplyService } from '../services/telegram-reply.service.js';

const body = {
  update_id: 1001,
  message: {
    chat: { id: 1789162933 },
    from: { id: 1789162933 },
    text: '/start',
  },
};

const fetchMock = vi.hoisted(() => vi.fn());
vi.stubGlobal('fetch', fetchMock);

afterEach(() => {
  fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200 });
  delete process.env.TELEGRAM_BOT_TOKEN;
});

describe('TelegramReplyService', () => {
  it('sends a welcome reply for /start', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-token';
    const service = new TelegramReplyService();

    await service.replyToUpdate(body, 'START');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.telegram.org/bottest-token/sendMessage');
    const payload = JSON.parse(init.body as string) as {
      chat_id: number;
      text: string;
    };
    expect(payload.chat_id).toBe(1789162933);
    expect(payload.text).toContain('Welcome to Ordexa');
    expect(payload.text).toContain('CONFIRM');
  });

  it('does not send a reply for updates with no outcome text', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-token';
    const service = new TelegramReplyService();

    await service.replyToUpdate(body, 'NO_MESSAGE');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('includes only the short order id in confirmation replies and swallows API errors', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-token';
    fetchMock.mockResolvedValue({ ok: false, status: 403 });
    const service = new TelegramReplyService();

    await service.replyToUpdate(
      body,
      'ORDER_CONFIRMED',
      'efdec377-1661-4364-8403-ea5b744d44d3',
    );

    const payload = JSON.parse(
      (fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string,
    ) as { text: string };
    expect(payload.text).toContain('efdec377');
    expect(payload.text).not.toContain('Test Buyer');
  });

  it('skips sending when no bot token is configured', async () => {
    const service = new TelegramReplyService();
    await service.replyToUpdate(body, 'START');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
