import {
  Controller,
  Headers,
  HttpCode,
  Inject,
  Post,
  Body,
  UnauthorizedException,
} from '@nestjs/common';
import {
  TelegramConfigService,
  telegramWebhookSecretMatches,
} from '../telegram-config.service.js';
import { TelegramDiagnosticService } from '../services/telegram-diagnostic.service.js';
import { TelegramReplyService } from '../services/telegram-reply.service.js';

@Controller('api/v1/sales-assistant')
export class TelegramWebhookController {
  constructor(
    @Inject(TelegramConfigService)
    private readonly config: TelegramConfigService,
    @Inject(TelegramReplyService)
    private readonly reply: TelegramReplyService,
    @Inject(TelegramDiagnosticService)
    private readonly diagnostic: TelegramDiagnosticService,
  ) {}

  @Post('webhook')
  @HttpCode(202)
  async receive(
    @Headers('x-telegram-bot-api-secret-token') secret: string | undefined,
    @Body() body: unknown,
  ) {
    if (
      !telegramWebhookSecretMatches(process.env.TELEGRAM_WEBHOOK_SECRET, secret)
    )
      throw new UnauthorizedException('Invalid webhook secret.');
    const { data, outcome } = await this.config.receiveWebhookWithOutcome(body);
    // External replies are strictly outside the webhook transaction.
    await this.reply.replyToUpdate(body, outcome, data.orderId);
    await this.diagnostic.replyToUpdate(body, data.processed);
    return { data };
  }
}
