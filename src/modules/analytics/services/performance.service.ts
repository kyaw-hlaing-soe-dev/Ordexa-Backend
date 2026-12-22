import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import {
  requireShopMember,
  type ShopIdentity,
} from '../../memberships/index.js';
import {
  performancePeriodMap,
  type PerformancePeriodKey,
} from './performance-period.js';

const countsSchema = z.object({
  views: z.number().int().nonnegative().nullable(),
  likes: z.number().int().nonnegative().nullable(),
  comments: z.number().int().nonnegative().nullable(),
  shares: z.number().int().nonnegative().nullable(),
});
const dailySchema = countsSchema.extend({ date: z.iso.date() });
const videoSchema = countsSchema.extend({
  id: z.string().min(1),
  title: z.string(),
  publishedAt: z.iso.datetime(),
  thumbnail: z.url({ protocol: /^https$/ }).optional(),
  url: z.url({ protocol: /^https$/ }).optional(),
  format: z.string().optional(),
});
const evidenceSchema = z.array(
  z.object({
    source: z.string(),
    url: z.url({ protocol: /^https$/ }).optional(),
    observedAt: z.iso.datetime().optional(),
    note: z.string().max(500).optional(),
  }),
);

@Injectable()
export class PerformanceService {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async read(
    identity: ShopIdentity,
    businessId: string,
    period: PerformancePeriodKey,
  ) {
    const snapshot = await this.db.$transaction(async (tx) => {
      const member = await requireShopMember(tx, identity, businessId);
      if (member.role === 'STAFF') throw new ForbiddenException();
      return tx.performanceSnapshot.findFirst({
        where: { businessId, period: performancePeriodMap[period] },
        orderBy: [{ observedAt: 'desc' }, { id: 'asc' }],
      });
    });

    if (!snapshot) {
      return {
        businessId,
        provider: 'tiktok',
        period,
        status: 'unavailable',
        account: null,
        observedAt: null,
        report: null,
        evidence: [],
        verification: 'not_verified',
        message: 'No provider data has been imported for this business.',
      } as const;
    }

    const totals = countsSchema.safeParse(snapshot.totals);
    const previous = snapshot.previous
      ? countsSchema.safeParse(snapshot.previous)
      : undefined;
    const daily = z.array(dailySchema).safeParse(snapshot.daily);
    const videos = z.array(videoSchema).safeParse(snapshot.videos);
    const evidence = snapshot.evidence
      ? evidenceSchema.safeParse(snapshot.evidence)
      : { success: true as const, data: [] };
    if (
      !totals.success ||
      (previous && !previous.success) ||
      !daily.success ||
      !videos.success ||
      !evidence.success
    ) {
      return {
        businessId,
        provider: 'tiktok',
        period,
        status: 'unavailable',
        account: null,
        observedAt: snapshot.observedAt.toISOString(),
        report: null,
        evidence: [],
        verification: 'not_verified',
        message: 'Stored provider data did not match the performance contract.',
      } as const;
    }

    return {
      businessId,
      provider: 'tiktok',
      period,
      status: 'available_unverified',
      account: snapshot.accountName,
      observedAt: snapshot.observedAt.toISOString(),
      report: {
        totals: totals.data,
        ...(previous?.success ? { previous: previous.data } : {}),
        daily: daily.data,
        videos: videos.data,
      },
      evidence: evidence.data,
      verification: 'not_verified',
      source: snapshot.source.toLowerCase(),
    } as const;
  }
}
