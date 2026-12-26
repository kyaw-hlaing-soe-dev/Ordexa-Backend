export { SalesAssistantModule } from './sales-assistant.module.js';
export { TelegramConfigService } from './telegram-config.service.js';
export { TelegramOrderIntakeService } from './services/telegram-order-intake.service.js';
export { ORDER_INTAKE_PORT } from './contracts/order-intake.port.js';
export type {
  OrderIntakePort,
  CreateConfirmedOrderIntakeInput,
  CreateConfirmedOrderIntakeResult,
  OrderIntakeItem,
} from './contracts/order-intake.port.js';
