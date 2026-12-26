import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { parseIdempotencyKey } from '../../../common/pipes/idempotency-key.js';
import { parse } from '../../../common/pipes/parse.js';
import { SessionAuthGuard, type SessionRequest } from '../../auth/index.js';
import {
  changeSchema,
  confirmSchema,
  createCustomerSchema,
  customerListQuerySchema,
  updateCustomerSchema,
} from '../dto/customer.dto.js';
import { CustomersExportService } from '../services/customers-export.service.js';
import { CustomersService } from '../services/customers.service.js';

@Controller('api/v1/businesses/:businessId/customers')
@UseGuards(SessionAuthGuard)
export class CustomersController {
  constructor(
    @Inject(CustomersService) private readonly customers: CustomersService,
    @Inject(CustomersExportService)
    private readonly exporter: CustomersExportService,
  ) {}

  @Get()
  list(
    @Param('businessId') businessId: string,
    @Req() req: SessionRequest,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const filter = parse(customerListQuerySchema, { q, page, pageSize });
    return this.customers.list(req, businessId, filter);
  }

  @Get('export.csv')
  async exportCsv(
    @Param('businessId') businessId: string,
    @Req() req: SessionRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.customers.exportRows(req, businessId);
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader(
      'Content-Disposition',
      'attachment; filename="customers.csv"',
    );
    return this.exporter.toCsv(result.data);
  }

  @Post(':customerId/preview')
  preview(
    @Param('businessId') shop: string,
    @Param('customerId') id: string,
    @Req() req: SessionRequest,
    @Body() body: unknown,
  ) {
    return this.customers.preview(
      req,
      shop,
      parse(z.uuid(), id),
      parse(changeSchema, body),
    );
  }

  @Post(':customerId/correct')
  correct(
    @Param('businessId') shop: string,
    @Param('customerId') id: string,
    @Req() req: SessionRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string,
  ) {
    return this.customers.apply(
      req,
      shop,
      parse(z.uuid(), id),
      parseIdempotencyKey(key),
      parse(confirmSchema, body),
    );
  }

  @Get(':customerId')
  get(
    @Query('page') page: unknown,
    @Param('businessId') businessId: string,
    @Param('customerId') rawCustomerId: string,
    @Req() req: SessionRequest,
  ) {
    const customerId = parse(z.uuid(), rawCustomerId);
    return this.customers.get(
      req,
      businessId,
      customerId,
      parse(z.coerce.number().int().min(1).max(100000).default(1), page),
    );
  }

  @Post()
  create(
    @Param('businessId') businessId: string,
    @Req() req: SessionRequest,
    @Headers('idempotency-key') rawKey: string,
    @Body() body: unknown,
  ) {
    const input = parse(createCustomerSchema, body);
    const commandKey = parseIdempotencyKey(rawKey);
    return this.customers.create(req, businessId, commandKey, input);
  }

  @Patch(':customerId')
  update(
    @Param('businessId') businessId: string,
    @Param('customerId') rawCustomerId: string,
    @Req() req: SessionRequest,
    @Headers('idempotency-key') rawKey: string,
    @Body() body: unknown,
  ) {
    const customerId = parse(z.uuid(), rawCustomerId);
    const input = parse(updateCustomerSchema, body);
    const commandKey = parseIdempotencyKey(rawKey);
    return this.customers.update(
      req,
      businessId,
      customerId,
      commandKey,
      input,
    );
  }

  @Delete(':customerId')
  remove(
    @Param('businessId') businessId: string,
    @Param('customerId') rawCustomerId: string,
    @Req() req: SessionRequest,
  ) {
    const customerId = parse(z.uuid(), rawCustomerId);
    return this.customers.remove(req, businessId, customerId);
  }
}
