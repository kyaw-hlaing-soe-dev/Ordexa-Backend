import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ClerkIdentity, type SessionRequest } from '../../auth/index.js';
import { ShopService } from '../shop.service.js';

export interface MemberUpdateInput {
  role?: 'MANAGER' | 'STAFF';
  status?: 'ACTIVE' | 'SUSPENDED';
}

export interface MemberInvitationInput {
  email: string;
  role: 'MANAGER' | 'STAFF';
}

export interface MemberInvitationView {
  id: string;
  email: string;
  role: 'MANAGER' | 'STAFF';
  status: 'pending';
  createdAt: string;
  expiresAt: string;
}

@Injectable()
export class MembersService {
  constructor(
    @Inject(ShopService) private readonly shops: ShopService,
    @Inject(ClerkIdentity)
    private readonly identity: Pick<
      ClerkIdentity,
      | 'membership'
      | 'updateMembershipRole'
      | 'createOrganizationInvitation'
      | 'listOrganizationInvitations'
      | 'revokeOrganizationInvitation'
    >,
  ) {}

  listMembers(req: SessionRequest, businessId: string) {
    return this.shops.run(req, businessId, 'manage', async (tx, actor) => {
      if (actor.role !== 'OWNER') throw new ForbiddenException();
      const members = await tx.businessMember.findMany({
        where: { businessId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: {
          user: {
            select: { id: true, displayName: true, email: true },
          },
        },
      });
      return members.map((member) => ({
        id: member.id,
        userId: member.user.id,
        name: member.user.displayName,
        email: member.user.email,
        role: member.role,
        status: member.status,
        joinedAt: member.createdAt.toISOString(),
      }));
    });
  }

  async listInvitations(
    req: SessionRequest,
    businessId: string,
  ): Promise<{ data: MemberInvitationView[] }> {
    const organizationId = await this.ownerOrganization(req, businessId);
    const invitations =
      await this.identity.listOrganizationInvitations(organizationId);
    return {
      data: invitations.map((invitation) => ({
        id: invitation.id,
        email: invitation.emailAddress,
        role: invitation.role === 'org:manager' ? 'MANAGER' : 'STAFF',
        status: 'pending',
        createdAt: new Date(invitation.createdAt).toISOString(),
        expiresAt: new Date(invitation.expiresAt).toISOString(),
      })),
    };
  }

  async inviteMember(
    req: SessionRequest,
    businessId: string,
    input: MemberInvitationInput,
  ): Promise<{ data: MemberInvitationView }> {
    const organizationId = await this.ownerOrganization(req, businessId);
    const email = input.email.trim().toLowerCase();
    const pending =
      await this.identity.listOrganizationInvitations(organizationId);
    if (
      pending.some(
        (invitation) => invitation.emailAddress.toLowerCase() === email,
      )
    )
      throw new ConflictException(
        'An invitation is already pending for this email',
      );
    const invitation = await this.identity.createOrganizationInvitation(
      organizationId,
      email,
      input.role,
      req.subject,
    );
    try {
      await this.shops.run(req, businessId, 'manage', async (tx, actor) => {
        if (actor.role !== 'OWNER') throw new ForbiddenException();
        await tx.businessAuditLog.create({
          data: {
            businessId,
            actorId: actor.id,
            action: 'membership.invitation.created',
            resourceType: 'membership_invitation',
            resourceId: invitation.id,
            newValues: { role: input.role, status: 'pending' },
            requestId: randomUUID(),
          },
        });
      });
    } catch (error) {
      await this.identity
        .revokeOrganizationInvitation(
          organizationId,
          invitation.id,
          req.subject,
        )
        .catch(() => undefined);
      throw error;
    }
    return {
      data: {
        id: invitation.id,
        email: invitation.emailAddress,
        role: input.role,
        status: 'pending',
        createdAt: new Date(invitation.createdAt).toISOString(),
        expiresAt: new Date(invitation.expiresAt).toISOString(),
      },
    };
  }

  async revokeInvitation(
    req: SessionRequest,
    businessId: string,
    invitationId: string,
  ): Promise<{ data: { id: string; status: 'revoked' } }> {
    const organizationId = await this.ownerOrganization(req, businessId);
    const invitation = await this.identity.revokeOrganizationInvitation(
      organizationId,
      invitationId,
      req.subject,
    );
    await this.shops.run(req, businessId, 'manage', async (tx, actor) => {
      if (actor.role !== 'OWNER') throw new ForbiddenException();
      await tx.businessAuditLog.create({
        data: {
          businessId,
          actorId: actor.id,
          action: 'membership.invitation.revoked',
          resourceType: 'membership_invitation',
          resourceId: invitation.id,
          previousValues: { status: 'pending' },
          newValues: { status: 'revoked' },
          requestId: randomUUID(),
        },
      });
    });
    return {
      data: { id: invitation.id, status: 'revoked' },
    };
  }

  async updateMember(
    req: SessionRequest,
    businessId: string,
    memberId: string,
    change: MemberUpdateInput,
  ) {
    const result = await this.shops.run(
      req,
      businessId,
      'manage',
      async (tx, actor) => {
        if (actor.role !== 'OWNER') throw new ForbiddenException();
        const member = await tx.businessMember.findFirst({
          where: { id: memberId, businessId },
          include: {
            user: {
              select: {
                id: true,
                displayName: true,
                email: true,
                clerkId: true,
              },
            },
          },
        });
        if (!member) throw new NotFoundException();
        if (member.id === actor.id || member.role === 'OWNER')
          throw new ForbiddenException();
        return {
          ...member,
          role: member.role as 'MANAGER' | 'STAFF',
        };
      },
    );
    const previous = result.data;
    const role = change.role ?? previous.role;
    const status = change.status ?? previous.status;
    if (role === previous.role && status === previous.status) {
      return {
        data: {
          id: previous.id,
          userId: previous.user.id,
          name: previous.user.displayName,
          email: previous.user.email,
          role: previous.role,
          status: previous.status,
          joinedAt: previous.createdAt.toISOString(),
        },
      };
    }

    const organization = req.organization;
    const updateProviderRole = role !== previous.role;
    if (updateProviderRole) {
      if (!organization || !previous.user.clerkId)
        throw new ConflictException('Provider membership is unavailable');
      await this.identity.updateMembershipRole(
        previous.user.clerkId,
        organization,
        role,
      );
    }
    try {
      return await this.shops.run(
        req,
        businessId,
        'manage',
        async (tx, actor) => {
          if (actor.role !== 'OWNER') throw new ForbiddenException();
          const member = await tx.businessMember.findFirst({
            where: { id: memberId, businessId },
            include: {
              user: {
                select: { id: true, displayName: true, email: true },
              },
            },
          });
          if (
            !member ||
            member.role !== previous.role ||
            member.status !== previous.status
          )
            throw new ConflictException('Membership changed; reload and retry');
          const updated = await tx.businessMember.update({
            where: { id: member.id },
            data: { role, status },
            include: {
              user: {
                select: { id: true, displayName: true, email: true },
              },
            },
          });
          await tx.businessAuditLog.create({
            data: {
              businessId,
              actorId: actor.id,
              action: 'membership.updated',
              resourceType: 'membership',
              resourceId: member.id,
              previousValues: {
                role: member.role,
                status: member.status,
              },
              newValues: { role, status },
              requestId: randomUUID(),
            },
          });
          return {
            id: updated.id,
            userId: updated.user.id,
            name: updated.user.displayName,
            email: updated.user.email,
            role: updated.role,
            status: updated.status,
            joinedAt: updated.createdAt.toISOString(),
          };
        },
      );
    } catch (error) {
      if (updateProviderRole && organization && previous.user.clerkId) {
        const currentMembership = await this.identity
          .membership(previous.user.clerkId, organization)
          .catch(() => null);
        if (currentMembership?.role === role)
          await this.identity
            .updateMembershipRole(
              previous.user.clerkId,
              organization,
              previous.role,
            )
            .catch(() => undefined);
      }
      throw error;
    }
  }

  private async ownerOrganization(req: SessionRequest, businessId: string) {
    const result = await this.shops.run(
      req,
      businessId,
      'manage',
      async (tx, actor) => {
        if (actor.role !== 'OWNER') throw new ForbiddenException();
        const business = await tx.business.findUnique({
          where: { id: businessId },
          select: { clerkOrgId: true },
        });
        if (!business?.clerkOrgId) throw new ConflictException();
        return business.clerkOrgId;
      },
    );
    return result.data;
  }
}
