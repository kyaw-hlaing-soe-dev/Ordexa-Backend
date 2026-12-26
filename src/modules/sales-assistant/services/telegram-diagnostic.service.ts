import { Injectable, Logger } from '@nestjs/common';

/**
 * Temporary local diagnostic reply, gated by TELEGRAM_DIAGNOSTIC_ECHO=true.
 *
 * Runs AFTER the webhook DB transaction commits (external call outside tx).
 * Errors are swallowed so Telegram still gets 202 and delivery is never blocked.
 * Never logs customer data, chat content or the bot token.
 */
@Injectable()
export class TelegramDiagnosticService {
  private readonly logger = new Logger(TelegramDiagnosticService.name);

  async replyToUpdate(body: unknown, processed: boolean): Promise<void> {
    if (process.env.TELEGRAM_DIAGNOSTIC_ECHO !== 'true') return;
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    if (!token) {
      this.logger.warn('Diagnostic echo enabled but TELEGRAM_BOT_TOKEN is missing');
      return;
    }
    const chatId = extractChatId(body);
    if (chatId === null) return;

    const updateId = extractUpdateId(body);
    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: `[Odexa diagnostic] Received update ${updateId ?? 'unknown'} (processed: ${processed})`,
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        this.logger.warn(`Diagnostic echo failed with HTTP ${response.status}`);
      }
    } catch {
      this.logger.warn('Diagnostic echo could not reach Telegram');
    }
  }
}

function extractChatId(body: unknown): string | number | null {
  if (!body || typeof body !== 'object') return null;
  const update = body as Record<string, unknown>;
  const candidates = [
    (update['message'] as Record<string, unknown> | undefined)?.['chat'],
    (update['edited_message'] as Record<string, unknown> | undefined)?.['chat'],
    (update['channel_post'] as Record<string, unknown> | undefined)?.['chat'],
    (
      (update['callback_query'] as Record<string, unknown> | undefined)?.[
        'message'
      ] as Record<string, unknown> | undefined
    )?.['chat'],
  ];
  for (const chat of candidates) {
    if (!chat || typeof chat !== 'object') continue;
    const id = (chat as Record<string, unknown>)['id'];
    if (typeof id === 'number' && Number.isSafeInteger(id)) return id;
    if (typeof id === 'string' && /^-?\d+$/.test(id)) return id;
  }
  return null;
}

function extractUpdateId(body: unknown): number | null {
  if (!body || typeof body !== 'object') return null;
  const id = (body as Record<string, unknown>)['update_id'];
  return typeof id === 'number' && Number.isSafeInteger(id) ? id : null;
}
