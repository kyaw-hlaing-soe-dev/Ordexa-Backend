import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { z } from 'zod';
import {
  TelegramDrafts,
  polling,
  botToken,
  installLocalToken,
} from './telegram-drafts.js';

@Injectable()
export class TelegramLocal implements OnModuleInit, OnModuleDestroy {
  constructor(@Inject(TelegramDrafts) private drafts: TelegramDrafts) {}
  private stop = new AbortController();
  private log = new Logger(TelegramLocal.name);
  onModuleInit() {
    if (polling() && botToken() && process.env.TELEGRAM_BUSINESS_ID)
      void this.loop();
  }
  onModuleDestroy() {
    this.stop.abort();
  }
  private async call(method: string, body: object, token = botToken()) {
    const response = await fetch(
      'https://api.telegram.org/bot' + token + '/' + method,
      {
        redirect: 'error',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.any([
          this.stop.signal,
          AbortSignal.timeout(method === 'getUpdates' ? 30000 : 7000),
        ]),
      },
    );
    if (!response.ok) throw new Error('Telegram unavailable');
    return z
      .object({ ok: z.literal(true), result: z.unknown() })
      .parse(await response.json()).result;
  }
  async verify(shop: string, token?: string) {
    try {
      const bot = z
        .object({
          is_bot: z.literal(true),
          username: z.string().regex(/^[a-zA-Z0-9_]{5,32}$/),
        })
        .parse(await this.call('getMe', {}, token));
      const webhook = z
        .object({ url: z.string() })
        .parse(await this.call('getWebhookInfo', {}, token));
      if (polling() && webhook.url)
        return { state: 'webhook_conflict' } as const;
      if (!polling() && !webhook.url) return { state: 'no_webhook' } as const;
      if (token) {
        installLocalToken(shop, token);
        void this.loop();
      }
      return { state: 'verified', username: bot.username } as const;
    } catch {
      return { state: 'failed' } as const;
    }
  }
  async dispatch(body: unknown) {
    const result = await this.drafts.receive(body);
    if ('reply' in result && result.reply) {
      try {
        await this.call('sendMessage', {
          chat_id: result.chat,
          text: result.reply,
          reply_markup: {
            keyboard: [[{ text: 'Done' }, { text: 'Cancel' }]],
            resize_keyboard: true,
          },
        });
      } catch {
        this.log.warn(
          'Telegram reply unavailable. Check Orders for saved drafts.',
        );
      }
    }
    return result.data;
  }
  private async loop() {
    let offset = 0;
    while (!this.stop.signal.aborted) {
      try {
        const updates = z
          .array(z.object({ update_id: z.int() }).passthrough())
          .parse(
            await this.call('getUpdates', {
              offset,
              allowed_updates: ['message'],
              timeout: 20,
              limit: 20,
            }),
          );
        for (const update of updates) {
          if (this.stop.signal.aborted) return;
          await this.dispatch(update);
          offset = update.update_id + 1;
        }
      } catch {
        if (this.stop.signal.aborted) return;
        this.log.warn(
          'Polling paused. Check bot settings, webhook conflicts and connectivity.',
        );
        await new Promise((resolve) => setTimeout(resolve, 5000));
      }
    }
  }
}
