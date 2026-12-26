import {
  Controller,
  Get,
  Inject,
  Param,
  Query,
  Req,
  UseGuards,
  Header,
} from '@nestjs/common';
import { SessionAuthGuard, type SessionRequest } from '../../auth/index.js';
import { ShopService } from '../../memberships/index.js';
import { parse } from '../../../common/pipes/parse.js';
import { reportFilter, salesReport } from '../services/sales-report.js';
@Controller('api/v1/businesses/:businessId/sales-overview')
@UseGuards(SessionAuthGuard)
export class SalesReportController {
  constructor(@Inject(ShopService) private shop: ShopService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  report(
    @Req() req: SessionRequest,
    @Param('businessId') id: string,
    @Query() query: unknown,
  ) {
    return this.shop.run(req, id, 'manage', (tx) =>
      salesReport(tx, id, parse(reportFilter, query)),
    );
  }
  @Get('export')
  @Header('Cache-Control', 'private, no-store')
  export(
    @Req() req: SessionRequest,
    @Param('businessId') id: string,
    @Query() query: unknown,
  ) {
    return this.shop.run(
      req,
      id,
      'manage',
      (tx) => salesReport(tx, id, parse(reportFilter, query), true),
      15000,
    );
  }
}
