import { StockWork } from '../services/stock-work.js';
import { workSchema } from '../dto/session.dto.js';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { parseIdempotencyKey } from '../../../common/pipes/idempotency-key.js';
import { parse } from '../../../common/pipes/parse.js';
import { SessionAuthGuard, type SessionRequest } from '../../auth/index.js';
import {
  adjustInventorySchema,
  createWarehouseSchema,
  inventoryFilterSchema,
} from '../dto/inventory.dto.js';
import { InventoryService } from '../services/inventory.service.js';

@Controller('api/v1/businesses/:businessId')
@UseGuards(SessionAuthGuard)
export class InventoryController {
  constructor(
    @Inject(StockWork) private readonly work: StockWork,
    @Inject(InventoryService) private readonly inventory: InventoryService,
  ) {}

  @Post('inventory/work')
  @HttpCode(200)
  session(
    @Param('businessId') id: string,
    @Req() req: SessionRequest,
    @Headers('idempotency-key') key: string,
    @Body() body: unknown,
  ) {
    return this.work.run(
      req,
      id,
      parseIdempotencyKey(key),
      parse(workSchema, body),
    );
  }
  @Post('inventory/receipt')
  @HttpCode(200)
  receipt(
    @Param('businessId') id: string,
    @Req() req: SessionRequest,
    @Headers('idempotency-key') key: string,
  ) {
    return this.inventory.receipt(req, id, parseIdempotencyKey(key));
  }
  @Get('inventory')
  list(
    @Param('businessId') businessId: string,
    @Req() req: SessionRequest,
    @Query('variantId') variantId?: string,
    @Query('warehouseId') warehouseId?: string,
  ) {
    const filter = parse(inventoryFilterSchema, { variantId, warehouseId });
    return this.inventory.list(req, businessId, filter);
  }

  @Get('inventory/movements')
  movements(
    @Param('businessId') businessId: string,
    @Req() req: SessionRequest,
    @Query('variantId') variantId?: string,
    @Query('warehouseId') warehouseId?: string,
  ) {
    const filter = parse(inventoryFilterSchema, { variantId, warehouseId });
    return this.inventory.movements(req, businessId, filter);
  }

  @Get('warehouses')
  warehouses(
    @Param('businessId') businessId: string,
    @Req() req: SessionRequest,
  ) {
    return this.inventory.warehouses(req, businessId);
  }

  @Post('warehouses')
  createWarehouse(
    @Param('businessId') businessId: string,
    @Req() req: SessionRequest,
    @Headers('idempotency-key') rawKey: string,
    @Body() body: unknown,
  ) {
    const input = parse(createWarehouseSchema, body);
    const commandKey = parseIdempotencyKey(rawKey);
    return this.inventory.createWarehouse(req, businessId, commandKey, input);
  }

  @Post('inventory/adjustments')
  @HttpCode(200)
  adjust(
    @Param('businessId') businessId: string,
    @Req() req: SessionRequest,
    @Headers('idempotency-key') rawKey: string,
    @Body() body: unknown,
  ) {
    const input = parse(adjustInventorySchema, body);
    const commandKey = parseIdempotencyKey(rawKey);
    return this.inventory.adjust(req, businessId, commandKey, input);
  }
}
