import { Inject, Injectable, ForbiddenException } from '@nestjs/common';
import type { AiFeature, Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AiJobsService } from '../ai-usage/index.js';
import { requireShopMember, type ShopIdentity } from '../memberships/index.js';

@Injectable()
export class MarketingAnalystService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AiJobsService) private readonly jobs: AiJobsService,
  ) {}

  async queueResearch(
    identity: ShopIdentity,
    businessId: string,
    request: Prisma.InputJsonValue,
  ) {
    const member = await this.db.$transaction((tx) =>
      requireShopMember(tx, identity, businessId),
    );
    if (member.role === 'STAFF') throw new ForbiddenException();
    return this.jobs.enqueue({
      businessId,
      requestedBy: member.id,
      feature: 'MARKETING_ANALYST' satisfies AiFeature,
      request,
    });
  }
}
