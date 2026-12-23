import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { SessionAuthGuard, type SessionRequest } from '../auth/index.js';
import { ShopService } from '../memberships/index.js';
import { parse } from '../../common/pipes/parse.js';
import { profileSchema } from './profile.dto.js';
@Controller('api/v1/businesses/:businessId/profile')
@UseGuards(SessionAuthGuard)
export class ProfileController {
  constructor(@Inject(ShopService) private shop: ShopService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  read(@Param('businessId') businessId: string, @Req() req: SessionRequest) {
    return this.shop.run(
      req,
      businessId,
      'checkout',
      async (tx) =>
        (await tx.businessProfile.findUnique({ where: { businessId } }))
          ?.details ?? null,
    );
  }
  @Patch()
  @Header('Cache-Control', 'private, no-store')
  save(
    @Param('businessId') businessId: string,
    @Req() req: SessionRequest,
    @Body() body: unknown,
  ) {
    const details = parse(profileSchema, body);
    return this.shop.run(req, businessId, 'owner', async (tx, actor) => {
      const current = await tx.business.findUnique({
        where: { id: businessId },
        select: {
          name: true,
          profile: { select: { id: true, details: true } },
        },
      });
      if (!current) throw new NotFoundException();
      await tx.business.update({
        where: { id: businessId },
        data: { name: details.name },
      });
      const profile = await tx.businessProfile.upsert({
        where: { businessId },
        create: { businessId, details },
        update: { details },
      });
      const previousDetails =
        current.profile?.details &&
        typeof current.profile.details === 'object' &&
        !Array.isArray(current.profile.details)
          ? (current.profile.details as Record<string, unknown>)
          : {};
      await tx.businessAuditLog.create({
        data: {
          businessId,
          actorId: actor.id,
          action: 'profile.updated',
          resourceType: 'business_profile',
          resourceId: profile.id,
          previousValues: {
            name: current.name,
            category: previousDetails.category ?? null,
          },
          newValues: { name: details.name, category: details.category },
          requestId: randomUUID(),
        },
      });
      return details;
    });
  }
}
