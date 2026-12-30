import {
  ForbiddenException,
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { SessionRequest } from '../../auth/index.js';
import { canAdminister } from '../policies/admin-permission.policy.js';
import { AdminQueries } from '../repositories/admin-queries.js';

export type PlatformAdminRequest = SessionRequest & {
  platformAdminId: string;
  platformUserId: string;
};

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(@Inject(AdminQueries) private readonly admins: AdminQueries) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<SessionRequest>();
    const user = await this.admins.findAdministrator(request.subject);
    if (
      !user ||
      !canAdminister(
        { id: user.id, status: user.status },
        user.admin
          ? {
              userId: user.admin.userId,
              status: user.admin.status,
              role: user.admin.role,
              revokedAt: user.admin.revokedAt,
            }
          : null,
        request.secondFactor ? 'aal2' : 'aal1',
      )
    )
      throw new ForbiddenException();

    Object.assign(request, {
      platformAdminId: user.admin!.id,
      platformUserId: user.id,
    });
    return true;
  }
}
