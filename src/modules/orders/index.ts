export { OrdersModule } from './orders.module.js';
export { orderSummary, attention, recentOrders } from './dashboard.read.js';
export { ORDER_INTAKE_PORT } from './contracts/order-intake.port.js';
export type {
  OrderIntakePort,
  OrderIntakeItem,
  CreateConfirmedOrderIntakeInput,
  CreateConfirmedOrderIntakeResult,
} from './contracts/order-intake.port.js';
export { OrderIntakeAdapter } from './services/order-intake.adapter.js';
