import { SalesReportController } from './controllers/sales-report.controller.js';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/database/prisma.module.js';
import { AuthModule } from '../auth/index.js';
import { MembershipsModule } from '../memberships/index.js';
import { ShopOrdersController } from './controllers/shop-orders.controller.js';
import { ORDER_INTAKE_PORT } from './contracts/order-intake.port.js';
import { OrderIntakeAdapter } from './services/order-intake.adapter.js';

@Module({
  imports: [PrismaModule, AuthModule, MembershipsModule],
  controllers: [ShopOrdersController, SalesReportController],
  providers: [
    OrderIntakeAdapter,
    { provide: ORDER_INTAKE_PORT, useClass: OrderIntakeAdapter },
  ],
  exports: [ORDER_INTAKE_PORT],
})
export class OrdersModule {}
