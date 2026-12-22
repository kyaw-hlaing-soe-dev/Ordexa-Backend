import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { requireShopMember, type ShopIdentity } from '../memberships/index.js';

type PlanInput = {
  title: string;
  payload: Prisma.InputJsonValue;
  evidence?: Prisma.InputJsonValue;
};

const planSelect = {
  id: true,
  businessId: true,
  title: true,
  status: true,
  payload: true,
  evidence: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class MarketingPlansService {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  list(identity: ShopIdentity, businessId: string) {
    return this.db.$transaction(async (tx) => {
      const member = await requireShopMember(tx, identity, businessId);
      this.requireOwner(member.role);
      return tx.savedMarketingPlan.findMany({
        where: { businessId },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        select: planSelect,
      });
    });
  }

  create(identity: ShopIdentity, businessId: string, input: PlanInput) {
    return this.db.$transaction(async (tx) => {
      const member = await requireShopMember(tx, identity, businessId);
      this.requireOwner(member.role);
      return tx.savedMarketingPlan.create({
        data: {
          businessId,
          createdBy: member.id,
          title: input.title,
          payload: input.payload,
          evidence: input.evidence,
        },
        select: planSelect,
      });
    });
  }

  update(
    identity: ShopIdentity,
    businessId: string,
    planId: string,
    input: PlanInput,
  ) {
    return this.db.$transaction(async (tx) => {
      const member = await requireShopMember(tx, identity, businessId);
      this.requireOwner(member.role);
      const plan = await tx.savedMarketingPlan.findUnique({
        where: { businessId_id: { businessId, id: planId } },
        select: { status: true },
      });
      if (!plan) throw new NotFoundException('Marketing plan was not found.');
      if (plan.status !== 'DRAFT')
        throw new ConflictException(
          'Only draft marketing plans can be edited.',
        );
      return tx.savedMarketingPlan.update({
        where: { businessId_id: { businessId, id: planId } },
        data: {
          title: input.title,
          payload: input.payload,
          evidence: input.evidence,
        },
        select: planSelect,
      });
    });
  }

  async delete(identity: ShopIdentity, businessId: string, planId: string) {
    await this.db.$transaction(async (tx) => {
      const member = await requireShopMember(tx, identity, businessId);
      this.requireOwner(member.role);
      const plan = await tx.savedMarketingPlan.findUnique({
        where: { businessId_id: { businessId, id: planId } },
        select: { status: true },
      });
      if (!plan) throw new NotFoundException('Marketing plan was not found.');
      if (plan.status !== 'DRAFT')
        throw new ConflictException(
          'Only draft marketing plans can be deleted.',
        );
      await tx.savedMarketingPlan.delete({
        where: { businessId_id: { businessId, id: planId } },
      });
    });
  }

  private requireOwner(role: string) {
    if (role !== 'OWNER')
      throw new ForbiddenException('Only the shop owner can access plans.');
  }
}
