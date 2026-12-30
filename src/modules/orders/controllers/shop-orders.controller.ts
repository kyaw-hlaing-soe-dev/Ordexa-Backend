import { lookupContact, contactQuery } from '../../customers/index.js';
import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SessionAuthGuard, type SessionRequest } from '../../auth/index.js';
import { ShopService } from '../../memberships/index.js';
import { parse } from '../../../common/pipes/parse.js';
import { z } from 'zod';
import {
  getOrder,
  list,
  create,
  manual,
  transition,
} from '../services/shop-orders.js';
import { workflow } from '../dto/workflow.js';
import { runWorkflow } from '../services/workflow.js';
import { NotFoundException } from '@nestjs/common';
@Controller('api/v1/businesses/:businessId/orders')
@UseGuards(SessionAuthGuard)
export class ShopOrdersController {
  constructor(@Inject(ShopService) private shop: ShopService) {}
  @Get() list(@Param('businessId') id: string, @Req() req: SessionRequest) {
    return this.shop.run(req, id, 'manage', (tx) => list(tx, id));
  }
  @Post('contact')
  @HttpCode(200)
  contact(
    @Param('businessId') businessId: string,
    @Req() req: SessionRequest,
    @Body() body: unknown,
  ) {
    return this.shop.run(req, businessId, 'checkout', (tx) =>
      lookupContact(tx, businessId, parse(contactQuery, body)),
    );
  }
  @Get('mine') mine(
    @Param('businessId') id: string,
    @Req() req: SessionRequest,
  ) {
    return this.shop.run(req, id, 'checkout', (tx, m) => list(tx, id, m.id));
  }
  @Header('Cache-Control', 'private, no-store')
  @Get(':orderId/images/:imageId')
  image(
    @Param('businessId') businessId: string,
    @Param('orderId') orderId: string,
    @Param('imageId') imageId: string,
    @Req() req: SessionRequest,
  ) {
    return this.shop.run(req, businessId, 'manage', async (tx) => {
      const e = await tx.telegramImage.findFirst({
        where: {
          businessId,
          orderId: parse(z.uuid(), orderId),
          id: parse(z.uuid(), imageId),
        },
        select: { bytes: true },
      });
      if (!e?.bytes) throw new NotFoundException();
      return Buffer.from(e.bytes).toString('base64');
    });
  }
  @Get(':orderId/evidence/:eventId') proof(
    @Param('businessId') businessId: string,
    @Param('orderId') orderId: string,
    @Param('eventId') eventId: string,
    @Req() req: SessionRequest,
  ) {
    return this.shop.run(req, businessId, 'manage', async (tx) => {
      const e = await tx.orderEvent.findFirst({
        where: {
          businessId,
          orderId: parse(z.uuid(), orderId),
          id: parse(z.uuid(), eventId),
        },
        select: { evidence: true },
      });
      if (!e?.evidence) throw new NotFoundException();
      return Buffer.from(e.evidence).toString('base64');
    });
  }
  @Post(':orderId/workflow')
  @HttpCode(200)
  workflow(
    @Param('businessId') id: string,
    @Param('orderId') orderId: string,
    @Req() req: SessionRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string,
  ) {
    return this.shop.run(req, id, 'checkout', (tx, m) =>
      runWorkflow(
        tx,
        m,
        parse(z.uuid(), orderId),
        parse(workflow, body),
        parse(z.uuid(), key),
      ),
    );
  }
  @Get(':orderId') get(
    @Param('businessId') id: string,
    @Param('orderId') orderId: string,
    @Req() req: SessionRequest,
  ) {
    return this.shop.run(req, id, 'manage', (tx) =>
      getOrder(tx, id, parse(z.uuid(), orderId)),
    );
  }
  @Post() create(
    @Param('businessId') id: string,
    @Req() req: SessionRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string,
  ) {
    return this.shop.run(req, id, 'checkout', (tx, m) =>
      create(tx, m, parse(manual, body), parse(z.uuid(), key)),
    );
  }
  @Post(':orderId/:action')
  @HttpCode(200)
  update(
    @Param('businessId') id: string,
    @Param('orderId') orderId: string,
    @Param('action') action: string,
    @Body() body: unknown,
    @Req() req: SessionRequest,
    @Headers('idempotency-key') rawKey: string,
  ) {
    const status = (
      {
        confirm: 'CONFIRMED',
        pack: 'PACKED',
        deliver: 'DELIVERED',
        cancel: 'CANCELLED',
      } as const
    )[parse(z.enum(['confirm', 'pack', 'deliver', 'cancel']), action)];
    const key = parse(
      z
        .string()
        .trim()
        .min(1)
        .max(128)
        .regex(/^[A-Za-z0-9._:-]+$/),
      rawKey,
    );
    return this.shop.run(req, id, 'manage', (tx, m) =>
      transition(
        tx,
        m,
        parse(z.uuid(), orderId),
        status,
        key,
        parse(
          z.object({ version: z.int().nonnegative().optional() }).optional(),
          body,
        )?.version,
      ),
    );
  }
}
