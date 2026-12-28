import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { AdminRepository } from '../repositories/admin.repository.js';
import { AdminQueries } from '../repositories/admin-queries.js';

@Injectable()
export class AdminService {
  constructor(
    @Inject(AdminQueries) private readonly queries: AdminQueries,
    @Inject(AdminRepository) private readonly repository: AdminRepository,
  ) {}

  async me(subject: string) {
    const user = await this.queries.findAdministrator(subject);
    if (!user?.admin) throw new ForbiddenException();
    return {
      userId: user.id,
      displayName: user.displayName,
      email: user.email,
      role: user.admin.role,
    };
  }

  dashboard() {
    return this.queries.overview();
  }

  users() {
    return this.queries.listUsers();
  }

  user(userId: string) {
    return this.queries.user(userId);
  }

  businesses() {
    return this.queries.listBusinesses();
  }

  business(businessId: string) {
    return this.queries.business(businessId);
  }

  memberships() {
    return this.queries.listMemberships();
  }

  administrators() {
    return this.queries.listAdministrators();
  }

  settings() {
    return this.queries.readSettings();
  }

  auditLogs() {
    return this.queries.listAuditLogs();
  }

  aiUsage() {
    return this.queries.aiUsage();
  }

  suspendUser(adminId: string, userId: string, reason: string) {
    return this.repository.setUserStatus(adminId, userId, 'SUSPENDED', reason);
  }

  activateUser(adminId: string, userId: string) {
    return this.repository.setUserStatus(
      adminId,
      userId,
      'ACTIVE',
      'Reactivated by Super Admin',
    );
  }

  suspendBusiness(adminId: string, businessId: string, reason: string) {
    return this.repository.setBusinessStatus(
      adminId,
      businessId,
      'SUSPENDED',
      reason,
    );
  }

  activateBusiness(adminId: string, businessId: string) {
    return this.repository.setBusinessStatus(
      adminId,
      businessId,
      'ACTIVE',
      'Reactivated by Super Admin',
    );
  }

  grantAdministrator(adminId: string, userId: string) {
    return this.repository.grantAdministrator(adminId, userId);
  }

  revokeAdministrator(adminId: string, userId: string) {
    return this.repository.revokeAdministrator(adminId, userId);
  }

  updateSettings(adminId: string, value: unknown) {
    return this.repository.updateSettings(adminId, value);
  }

  updateBusinessAiLimit(adminId: string, businessId: string, value: unknown) {
    return this.repository.updateBusinessAiLimit(adminId, businessId, value);
  }
}
