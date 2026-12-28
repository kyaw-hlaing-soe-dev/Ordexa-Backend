import { TelegramSession } from './services/telegram-session.js';
import { TelegramDraftController } from './controllers/telegram-drafts.controller.js';
import { TelegramDrafts } from './services/telegram-drafts.js';
import { TelegramLocal } from './services/telegram-local.js';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/database/prisma.module.js';
import { AuthModule } from '../auth/index.js';
import { InventoryModule } from '../inventory/index.js';
import { OrdersModule } from '../orders/index.js';
import { TelegramConfigurationController } from './controllers/telegram-configuration.controller.js';
import { TelegramWebhookController } from './controllers/telegram-webhook.controller.js';
import { TelegramConfigService } from './telegram-config.service.js';
import { TelegramDiagnosticService } from './services/telegram-diagnostic.service.js';
import { TelegramOrderIntakeService } from './services/telegram-order-intake.service.js';
import { TelegramReplyService } from './services/telegram-reply.service.js';

@Module({
  imports: [PrismaModule, AuthModule, InventoryModule, OrdersModule],
  controllers: [
    TelegramDraftController,
    TelegramWebhookController,
    TelegramConfigurationController,
  ],
  providers: [
    TelegramLocal,
    TelegramDrafts,
    TelegramSession,
    TelegramConfigService,
    TelegramDiagnosticService,
    TelegramOrderIntakeService,
    TelegramReplyService,
  ],
  exports: [TelegramConfigService, TelegramOrderIntakeService],
})
export class SalesAssistantModule {}
