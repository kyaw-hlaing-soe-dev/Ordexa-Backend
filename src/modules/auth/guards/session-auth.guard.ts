import {
  Inject,
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import { ClerkIdentity, type Identity } from '../clerk-identity.js';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import { isTrialExpired } from '../../../common/business-trial.js';
export type SessionRequest = Request &
  Identity & { shopRole?: 'OWNER' | 'MANAGER' | 'STAFF' };
@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    @Inject(ClerkIdentity) private readonly identity: ClerkIdentity,
    @Inject(PrismaService) private readonly db: PrismaService,
  ) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<SessionRequest>();
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    if (!token) throw new UnauthorizedException();
    const verified = await this.identity.verify(token);
    Object.assign(req, verified);
    const businessId = req.params.businessId;
    if (businessId !== undefined) {
      if (typeof businessId !== 'string' || !businessId)
        throw new ForbiddenException();
      if (!verified.organization) throw new ForbiddenException();
      const member = await this.identity.membership(
        verified.subject,
        verified.organization,
      );
      if (!member) throw new ForbiddenException();
      const business = await this.db.business.findFirst({
        where: { id: businessId, clerkOrgId: verified.organization },
        select: { trialEndsAt: true },
      });
      if (!business) throw new ForbiddenException();
      if (isTrialExpired(business.trialEndsAt))
        throw new ForbiddenException({
          code: 'TRIAL_EXPIRED',
          message: 'This shop trial has ended.',
        });
      req.shopRole = member.role;
    }
    return true;
  }
}
