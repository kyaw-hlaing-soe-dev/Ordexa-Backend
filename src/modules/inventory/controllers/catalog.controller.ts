import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { parseIdempotencyKey } from '../../../common/pipes/idempotency-key.js';
import { parse } from '../../../common/pipes/parse.js';
import { SessionAuthGuard, type SessionRequest } from '../../auth/index.js';
import {
  adjustVariantStockSchema,
  batchSchema,
  createCategorySchema,
  createProductSchema,
  createVariantSchema,
  updateProductSchema,
  updateVariantSchema,
} from '../dto/catalog.dto.js';
import { CatalogService } from '../services/catalog.service.js';

@Controller('api/v1/businesses/:businessId/products')
@UseGuards(SessionAuthGuard)
export class CatalogController {
  constructor(
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}

  @Get()
  list(@Param('businessId') businessId: string, @Req() req: SessionRequest) {
    return this.catalog.list(req, businessId);
  }

  @Get('categories')
  categories(
    @Param('businessId') businessId: string,
    @Req() req: SessionRequest,
  ) {
    return this.catalog.categories(req, businessId);
  }

  @Post('categories')
  createCategory(
    @Param('businessId') businessId: string,
    @Req() req: SessionRequest,
    @Headers('idempotency-key') rawKey: string,
    @Body() body: unknown,
  ) {
    const input = parse(createCategorySchema, body);
    const commandKey = parseIdempotencyKey(rawKey);
    return this.catalog.createCategory(req, businessId, commandKey, input);
  }

  @Post('batch')
  batch(
    @Param('businessId') id: string,
    @Req() req: SessionRequest,
    @Headers('idempotency-key') key: string,
    @Body() body: unknown,
  ) {
    return this.catalog.batch(
      req,
      id,
      parseIdempotencyKey(key),
      parse(batchSchema, body),
    );
  }
  @Post()
  create(
    @Param('businessId') businessId: string,
    @Req() req: SessionRequest,
    @Headers('idempotency-key') rawKey: string,
    @Body() body: unknown,
  ) {
    const input = parse(createProductSchema, body);
    const commandKey = parseIdempotencyKey(rawKey);
    return this.catalog.createProduct(req, businessId, commandKey, input);
  }

  @Post(':productId/variants')
  createVariant(
    @Param('businessId') businessId: string,
    @Param('productId') rawProductId: string,
    @Req() req: SessionRequest,
    @Headers('idempotency-key') rawKey: string,
    @Body() body: unknown,
  ) {
    const productId = parse(z.uuid(), rawProductId);
    const input = parse(createVariantSchema, body);
    const commandKey = parseIdempotencyKey(rawKey);
    return this.catalog.createVariant(
      req,
      businessId,
      productId,
      commandKey,
      input,
    );
  }

  @Patch(':productId')
  updateProduct(
    @Param('businessId') businessId: string,
    @Param('productId') rawProductId: string,
    @Req() req: SessionRequest,
    @Headers('idempotency-key') rawKey: string,
    @Body() body: unknown,
  ) {
    const productId = parse(z.uuid(), rawProductId);
    const input = parse(updateProductSchema, body);
    const commandKey = parseIdempotencyKey(rawKey);
    return this.catalog.updateProduct(
      req,
      businessId,
      productId,
      commandKey,
      input,
    );
  }

  @Patch(':productId/variants/:variantId')
  updateVariant(
    @Param('businessId') businessId: string,
    @Param('productId') rawProductId: string,
    @Param('variantId') rawVariantId: string,
    @Req() req: SessionRequest,
    @Headers('idempotency-key') rawKey: string,
    @Body() body: unknown,
  ) {
    const productId = parse(z.uuid(), rawProductId);
    const variantId = parse(z.uuid(), rawVariantId);
    const input = parse(updateVariantSchema, body);
    const commandKey = parseIdempotencyKey(rawKey);
    return this.catalog.updateVariant(
      req,
      businessId,
      productId,
      variantId,
      commandKey,
      input,
    );
  }

  @Post(':variantId/adjustments')
  @HttpCode(200)
  adjust(
    @Param('businessId') businessId: string,
    @Param('variantId') rawVariantId: string,
    @Req() req: SessionRequest,
    @Headers('idempotency-key') rawKey: string,
    @Body() body: unknown,
  ) {
    const variantId = parse(z.uuid(), rawVariantId);
    const input = parse(adjustVariantStockSchema, body);
    const commandKey = parseIdempotencyKey(rawKey);
    return this.catalog.adjustVariantStock(
      req,
      businessId,
      variantId,
      commandKey,
      input,
    );
  }
}
