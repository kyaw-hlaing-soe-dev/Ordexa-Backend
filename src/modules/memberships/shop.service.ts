import {
  Injectable,
  Inject,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import type { Prisma, BusinessMember } from '../../generated/prisma/client.js';
import { requireShopMember, type ShopIdentity } from './shop-access.js';
import { z } from 'zod';
@Injectable()
export class ShopService {
  constructor(@Inject(PrismaService) private db: PrismaService) {}
  run<T>(
    actor: ShopIdentity,
    id: string,
    permission: 'owner' | 'manage' | 'checkout',
    fn: (tx: Prisma.TransactionClient, m: BusinessMember) => Promise<T>,
    timeout?: number,
  ) {
    if (!z.uuid().safeParse(id).success) throw new BadRequestException();
    return this.db.$transaction(
      async (tx) => {
        const member = await requireShopMember(tx, actor, id);
        if (
          (permission === 'owner' && member.role !== 'OWNER') ||
          (permission === 'manage' && member.role === 'STAFF')
        )
          throw new ForbiddenException();
        return { data: await fn(tx, member) };
      },
      timeout ? { timeout } : undefined,
    );
  }
}
