import { Module } from '@nestjs/common';
import { createObserveModule } from '@nestjs/observe';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './modules/auth/index.js';
import { BusinessProfileModule } from './modules/business-profile/index.js';
import { InventoryModule } from './modules/inventory/index.js';
import { OrdersModule } from './modules/orders/index.js';
import { SalesAssistantModule } from './modules/sales-assistant/index.js';
import { AnalyticsModule } from './modules/analytics/index.js';
import { AdminModule } from './modules/admin/index.js';
import { MembershipsModule } from './modules/memberships/index.js';
import { CustomersModule } from './modules/customers/index.js';
import { MarketingAnalystModule } from './modules/marketing-analyst/index.js';
import { MarketingPlannerModule } from './modules/marketing-planner/index.js';
import { AiUsageModule } from './modules/ai-usage/index.js';
import { HealthModule } from './modules/health/index.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    AdminModule,
    MembershipsModule,
    CustomersModule,
    MarketingAnalystModule,
    MarketingPlannerModule,
    AiUsageModule,
    HealthModule,
    AuthModule,
    BusinessProfileModule,
    InventoryModule,
    OrdersModule,
    SalesAssistantModule,
    AnalyticsModule,
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'all-in-one-management-backend',
    }),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
