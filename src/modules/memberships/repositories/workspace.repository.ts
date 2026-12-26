import {
  Inject,
  Injectable,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import type { BusinessRole } from '../../../generated/prisma/client.js';
import { createTrialDates } from '../../../common/business-trial.js';

export type WorkspaceMembership = {
  name: string;
  role: BusinessRole;
};

export type WorkspaceSync = {
  subject: string;
  email: string;
  displayName: string;
  organization?: string;
  membership: WorkspaceMembership | null;
};

@Injectable()
export class WorkspaceRepository {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async synchronize(input: WorkspaceSync) {
    const { subject, email, displayName, organization, membership } = input;
    await this.db.$transaction(async (tx) => {
      const pilot = process.env.PILOT_BUSINESS_ID;
      if (
        pilot &&
        (!organization ||
          !membership ||
          !(await tx.business.findFirst({
            where: { id: pilot, clerkOrgId: organization, status: 'ACTIVE' },
          })))
      )
        throw new ForbiddenException();
      const user = await tx.user.upsert({
        where: { clerkId: subject },
        create: { clerkId: subject, displayName, email },
        update: { displayName, email },
      });
      if (user.status !== 'ACTIVE') throw new ForbiddenException();
      if (!organization || !membership) return;

      let business = await tx.business.findUnique({
        where: { clerkOrgId: organization },
      });
      if (!business) {
        if (membership.role !== 'OWNER')
          throw new ConflictException('Owner must set up this shop first');
        const settings = await tx.platformSetting.findFirst({
          where: { key: 'platform' },
          orderBy: { version: 'desc' },
        });
        const flags = settings?.value as
          { registration?: boolean; defaultActive?: boolean } | undefined;
        if (flags?.registration === false) throw new ForbiddenException();
        const trial = createTrialDates();
        business = await tx.business.upsert({
          where: { clerkOrgId: organization },
          create: {
            clerkOrgId: organization,
            name: membership.name,
            status: flags?.defaultActive === false ? 'SUSPENDED' : 'ACTIVE',
            ...trial,
          },
          update: {},
        });
      }

      await tx.businessProfile.upsert({
        where: { businessId: business.id },
        create: { businessId: business.id },
        update: {},
      });

      await tx.businessMember.upsert({
        where: {
          businessId_userId: { businessId: business.id, userId: user.id },
        },
        create: {
          businessId: business.id,
          userId: user.id,
          role: membership.role,
        },
        update: { role: membership.role },
      });
    });
  }

  findSession(subject: string, organization?: string) {
    return this.db.user.findUnique({
      where: { clerkId: subject },
      include: {
        memberships: {
          where: {
            status: 'ACTIVE',
            ...(process.env.PILOT_BUSINESS_ID
              ? { businessId: process.env.PILOT_BUSINESS_ID }
              : {}),
            business: {
              status: 'ACTIVE',
              clerkOrgId: organization ?? '',
            },
          },
          include: { business: true },
        },
      },
    });
  }
}
