import { ConflictException, Inject, Injectable } from '@nestjs/common';
import type { AiFeature, Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { assertAiUsageAllowed, monthStart } from './ai-usage.policy.js';

@Injectable()
export class AiJobsService {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  enqueue(input: {
    businessId: string;
    requestedBy: string;
    feature: AiFeature;
    request: Prisma.InputJsonValue;
    now?: Date;
  }) {
    const month = monthStart(input.now ?? new Date());
    return this.db.$transaction(async (tx) => {
      const limit = await tx.aiUsageLimit.findUnique({
        where: { businessId: input.businessId },
      });
      assertAiUsageAllowed(limit, 0);
      // The first two requests of a month can arrive before either insert commits.
      await tx.aiUsagePeriod.createMany({
        data: [{ businessId: input.businessId, month, requestsUsed: 0 }],
        skipDuplicates: true,
      });
      const monthlyRequestLimit = limit?.monthlyRequestLimit ?? 0;

      const reserved = await tx.aiUsagePeriod.updateMany({
        where: {
          businessId: input.businessId,
          month,
          requestsUsed: { lt: monthlyRequestLimit },
        },
        data: { requestsUsed: { increment: 1 } },
      });
      if (reserved.count !== 1)
        assertAiUsageAllowed(limit, monthlyRequestLimit);

      return tx.aiJob.create({
        data: {
          businessId: input.businessId,
          requestedBy: input.requestedBy,
          feature: input.feature,
          request: input.request,
        },
        select: {
          id: true,
          businessId: true,
          feature: true,
          status: true,
          createdAt: true,
        },
      });
    });
  }

  async claimNext(feature?: AiFeature, businessId?: string) {
    return this.db.$transaction(async (tx) => {
      const job = await tx.aiJob.findFirst({
        where: {
          status: 'QUEUED',
          ...(businessId ? { businessId } : {}),
          ...(feature ? { feature } : {}),
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, businessId: true },
      });
      if (!job) return null;

      const claimed = await tx.aiJob.updateMany({
        where: { ...job, status: 'QUEUED' },
        data: { status: 'RUNNING', startedAt: new Date() },
      });
      if (claimed.count !== 1) return null;

      return tx.aiJob.findUnique({
        where: { businessId_id: job },
      });
    });
  }

  async complete(
    businessId: string,
    jobId: string,
    result: Prisma.InputJsonValue,
  ) {
    const updated = await this.db.aiJob.updateMany({
      where: { businessId, id: jobId, status: 'RUNNING' },
      data: { status: 'COMPLETED', result, finishedAt: new Date() },
    });
    if (updated.count !== 1)
      throw new ConflictException('Only a running AI job can be completed.');
  }

  async fail(businessId: string, jobId: string, errorCode: string) {
    if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(errorCode))
      throw new ConflictException('Invalid AI job error code.');
    const updated = await this.db.aiJob.updateMany({
      where: { businessId, id: jobId, status: 'RUNNING' },
      data: { status: 'FAILED', errorCode, finishedAt: new Date() },
    });
    if (updated.count !== 1)
      throw new ConflictException('Only a running AI job can be failed.');
  }
}
