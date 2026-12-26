import { afterEach, describe, expect, it, vi } from 'vitest';
import { TelegramDiagnosticService } from '../services/telegram-diagnostic.service.js';

describe('TelegramDiagnosticService', () => {
  afterEach(() => {
    delete process.env.TELEGRAM_DIAGNOSTIC_ECHO;
    delete process.env.TELEGRAM_BOT_TOKEN;
    vi.unstubAllGlobals();
  });

  it('does nothing when the diagnostic flag is off', async () => {
    process.env.TELEGRAM_DIAGNOSTIC_ECHO = 'false';
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await new TelegramDiagnosticService().replyToUpdate(
      { update_id: 10, message: { chat: { id: 123 } } },
      false,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends a safe diagnostic reply when enabled and a chat id is present', async () => {
    process.env.TELEGRAM_DIAGNOSTIC_ECHO = 'true';
    process.env.TELEGRAM_BOT_TOKEN = 'test-token';
    const fetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetch);

    await new TelegramDiagnosticService().replyToUpdate(
      {
        update_id: 42,
        message: { chat: { id: 987654 }, text: 'customer private data' },
      },
      false,
    );

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/sendMessage');
    expect(init.method).toBe('POST');
    const payload = JSON.parse(init.body as string) as {
      chat_id: number;
      text: string;
    };
    expect(payload.chat_id).toBe(987654);
    expect(payload.text).toContain('42');
    expect(payload.text).not.toContain('customer private data');
  });

  it('swallows Telegram failures so webhook still returns 202', async () => {
    process.env.TELEGRAM_DIAGNOSTIC_ECHO = 'true';
    process.env.TELEGRAM_BOT_TOKEN = 'test-token';
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    await expect(
      new TelegramDiagnosticService().replyToUpdate(
        { update_id: 1, message: { chat: { id: 1 } } },
        false,
      ),
    ).resolves.toBeUndefined();
  });
});
