import { SalesReportController } from './controllers/sales-report.controller.js';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/index.js';
import { MembershipsModule } from '../memberships/index.js';
import { ShopOrdersController } from './controllers/shop-orders.controller.js';
@Module({
  imports: [AuthModule, MembershipsModule],
  controllers: [ShopOrdersController, SalesReportController],
})
export class OrdersModule {}
