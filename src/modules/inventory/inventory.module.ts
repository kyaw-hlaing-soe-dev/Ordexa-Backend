import { StockWork } from './services/stock-work.js';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/index.js';
import { MembershipsModule } from '../memberships/index.js';
import { CatalogController } from './controllers/catalog.controller.js';
import { InventoryController } from './controllers/inventory.controller.js';
import { CatalogService } from './services/catalog.service.js';
import { InventoryService } from './services/inventory.service.js';

@Module({
  imports: [AuthModule, MembershipsModule],
  controllers: [CatalogController, InventoryController],
  providers: [StockWork, CatalogService, InventoryService],
})
export class InventoryModule {}
