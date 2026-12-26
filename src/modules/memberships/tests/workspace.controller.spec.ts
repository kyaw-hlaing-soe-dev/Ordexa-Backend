import { ConflictException, ForbiddenException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  BusinessMember,
  Prisma,
} from '../../../generated/prisma/client.js';
import { ShopService } from '../shop.service.js';
import { MembersService } from '../services/members.service.js';
import { WorkspaceController } from '../workspace.controller.js';

describe('WorkspaceController employee access', () => {
  const owner = { id: 'owner-member', role: 'OWNER' } as BusinessMember;
  const employee = {
    id: 'employee-member',
    role: 'STAFF',
    status: 'ACTIVE',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    user: {
      id: 'employee-user',
      displayName: 'Employee',
      email: 'employee@example.test',
      clerkId: 'clerk-employee',
    },
  };
  const findFirstMember = vi.fn().mockResolvedValue(employee);
  const auditCreate = vi.fn().mockResolvedValue({});
  const updateMembershipRole = vi.fn().mockResolvedValue(undefined);
  const createOrganizationInvitation = vi.fn().mockResolvedValue({
    id: 'orginv_test',
    emailAddress: 'staff@example.test',
    status: 'pending',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    expiresAt: new Date('2026-01-31T00:00:00.000Z'),
  });
  const listOrganizationInvitations = vi.fn().mockResolvedValue([
    {
      id: 'orginv_test',
      emailAddress: 'staff@example.test',
      role: 'org:member',
      status: 'pending',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      expiresAt: new Date('2026-01-31T00:00:00.000Z'),
    },
  ]);
  const revokeOrganizationInvitation = vi.fn().mockResolvedValue({
    id: 'orginv_test',
    status: 'revoked',
  });
  const transaction = {
    business: {
      findUnique: vi.fn().mockResolvedValue({ clerkOrgId: 'clerk-org' }),
    },
    businessMember: {
      findMany: vi.fn().mockResolvedValue([employee]),
      findFirst: findFirstMember,
      update: vi.fn().mockResolvedValue({ ...employee, role: 'MANAGER' }),
    },
    businessAuditLog: { create: auditCreate },
  } as unknown as Prisma.TransactionClient;

  beforeEach(() => vi.clearAllMocks());

  function controller(actor: BusinessMember = owner) {
    const shop = {
      run: vi.fn(
        async (
          _request: unknown,
          _businessId: string,
          _permission: 'manage',
          callback: (
            tx: Prisma.TransactionClient,
            member: BusinessMember,
          ) => Promise<unknown>,
        ) => ({ data: await callback(transaction, actor) }),
      ),
    } as unknown as ShopService;
    const membersService = new MembersService(shop, {
      updateMembershipRole,
      membership: vi.fn().mockResolvedValue({ role: 'MANAGER' }),
      createOrganizationInvitation,
      listOrganizationInvitations,
      revokeOrganizationInvitation,
    } as never);
    return new WorkspaceController({} as never, membersService);
  }

  it('lists employee identity and membership state for the business owner', async () => {
    const result = await controller().members('business-id', {} as never);
    expect(result.data).toEqual([
      expect.objectContaining({
        id: 'employee-member',
        userId: 'employee-user',
        role: 'STAFF',
        status: 'ACTIVE',
      }),
    ]);
  });

  it('updates roles and writes a business audit entry', async () => {
    const result = await controller().updateMember(
      'business-id',
      'employee-member',
      { organization: 'clerk-org' } as never,
      { role: 'MANAGER' },
    );
    expect(result.data).toEqual(
      expect.objectContaining({ id: 'employee-member', role: 'MANAGER' }),
    );
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'membership.updated',
          previousValues: { role: 'STAFF', status: 'ACTIVE' },
          newValues: { role: 'MANAGER', status: 'ACTIVE' },
        }),
      }),
    );
    expect(updateMembershipRole).toHaveBeenCalledWith(
      'clerk-employee',
      'clerk-org',
      'MANAGER',
    );
  });

  it('denies employee access to non-owners and prevents editing an owner', async () => {
    const ownerMembership = { ...employee, id: 'owner-member', role: 'OWNER' };
    findFirstMember.mockResolvedValueOnce(ownerMembership as never);
    await expect(
      controller({ ...owner, role: 'MANAGER' }).members(
        'business-id',
        {} as never,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      controller().updateMember('business-id', 'owner-member', {} as never, {
        role: 'STAFF',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lists pending Clerk invitations for the owner and sends new role invitations', async () => {
    const result = await controller().invitations('business-id', {} as never);
    expect(result.data).toEqual([
      expect.objectContaining({
        id: 'orginv_test',
        email: 'staff@example.test',
        role: 'STAFF',
        status: 'pending',
      }),
    ]);
    listOrganizationInvitations.mockResolvedValueOnce([]);

    const invited = await controller().invite(
      'business-id',
      { subject: 'clerk-owner', organization: 'clerk-org' } as never,
      { email: ' STAFF@EXAMPLE.TEST ', role: 'STAFF' },
    );
    expect(invited.data).toEqual(
      expect.objectContaining({ id: 'orginv_test' }),
    );
    expect(createOrganizationInvitation).toHaveBeenCalledWith(
      'clerk-org',
      'staff@example.test',
      'STAFF',
      'clerk-owner',
    );
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'membership.invitation.created',
          resourceId: 'orginv_test',
        }),
      }),
    );
  });

  it('revokes a pending invitation and denies invitation access to managers', async () => {
    const result = await controller().revokeInvitation(
      'business-id',
      'orginv_test',
      { subject: 'clerk-owner', organization: 'clerk-org' } as never,
    );
    expect(result.data).toEqual({ id: 'orginv_test', status: 'revoked' });
    await expect(
      controller({ ...owner, role: 'MANAGER' }).invitations(
        'business-id',
        {} as never,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects duplicate pending invitations before calling Clerk', async () => {
    await expect(
      controller().invite(
        'business-id',
        { subject: 'clerk-owner', organization: 'clerk-org' } as never,
        { email: 'STAFF@EXAMPLE.TEST', role: 'STAFF' },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(createOrganizationInvitation).not.toHaveBeenCalled();
  });
});
