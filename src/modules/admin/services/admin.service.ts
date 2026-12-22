import { Inject, Injectable } from '@nestjs/common';
import { AdminRepository } from '../repositories/admin.repository.js';

@Injectable()
export class AdminService {
  constructor(
    @Inject(AdminRepository) private readonly repository: AdminRepository,
  ) {}

  async me(subject: string) {
    const user = await this.repository.findAdministrator(subject);
    return {
      userId: user!.id,
      displayName: user!.displayName,
      email: user!.email,
      role: user!.admin!.role,
    };
  }

  dashboard() {
    return this.repository.overview();
  }

  users() {
    return this.repository.listUsers();
  }

  user(userId: string) {
    return this.repository.user(userId);
  }

  businesses() {
    return this.repository.listBusinesses();
  }

  business(businessId: string) {
    return this.repository.business(businessId);
  }

  memberships() {
    return this.repository.listMemberships();
  }

  administrators() {
    return this.repository.listAdministrators();
  }

  settings() {
    return this.repository.readSettings();
  }

  auditLogs() {
    return this.repository.listAuditLogs();
  }

  aiUsage() {
    return this.repository.aiUsage();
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
