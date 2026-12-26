import { authorizedParties as readOrigins } from '../../config/env.validation.js';
import { createClerkClient, verifyToken } from '@clerk/backend';
import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
export type Identity = {
  subject: string;
  organization?: string;
  secondFactor: boolean;
};
export type ClerkUserProfile = {
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
  banned: boolean;
  locked: boolean;
};
export function clerk() {
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) throw new ServiceUnavailableException();
  return createClerkClient({ secretKey });
}
@Injectable()
export class ClerkIdentity {
  async profile(subject: string): Promise<ClerkUserProfile> {
    const user = await clerk()
      .users.getUser(subject)
      .catch(() => {
        throw new ServiceUnavailableException();
      });
    return {
      email: user.primaryEmailAddress?.emailAddress ?? null,
      emailVerified:
        user.primaryEmailAddress?.verification?.status === 'verified',
      displayName: user.fullName,
      banned: user.banned,
      locked: user.locked,
    };
  }

  async verify(token: string): Promise<Identity> {
    const secretKey = process.env.CLERK_SECRET_KEY;
    if (!secretKey) throw new ServiceUnavailableException();
    let authorizedParties: string[];
    try {
      authorizedParties = readOrigins();
    } catch {
      throw new ServiceUnavailableException();
    }
    const claims = await verifyToken(token, {
      secretKey,
      authorizedParties,
    }).catch(() => {
      throw new UnauthorizedException();
    });
    if (
      !claims.sub ||
      !claims.sid ||
      !claims.azp ||
      !authorizedParties.includes(claims.azp)
    )
      throw new UnauthorizedException();
    const session = await clerk()
      .sessions.getSession(claims.sid)
      .catch(() => {
        throw new UnauthorizedException();
      });
    if (session.status !== 'active' || session.userId !== claims.sub)
      throw new UnauthorizedException();
    const age = claims.fva?.[1] ?? -1;
    return {
      subject: claims.sub,
      organization:
        (claims.o as { id?: string } | undefined)?.id ??
        (typeof claims.org_id === 'string' ? claims.org_id : undefined),
      secondFactor: age >= 0 && age < 15,
    };
  }
  async membership(subject: string, organization: string) {
    const { data } = await clerk()
      .organizations.getOrganizationMembershipList({
        organizationId: organization,
        userId: [subject],
      })
      .catch(() => {
        throw new ServiceUnavailableException();
      });
    const membership = data.find((m) => m.publicUserData?.userId === subject);
    if (!membership) return null;
    const role = (
      {
        'org:admin': 'OWNER',
        'org:manager': 'MANAGER',
        'org:member': 'STAFF',
      } as const
    )[membership.role as 'org:admin' | 'org:manager' | 'org:member'];
    if (!role) return null;
    return { name: membership.organization.name, role };
  }

  async updateMembershipRole(
    subject: string,
    organization: string,
    role: 'MANAGER' | 'STAFF',
  ) {
    const clerkRole = role === 'MANAGER' ? 'org:manager' : 'org:member';
    await clerk()
      .organizations.updateOrganizationMembership({
        organizationId: organization,
        userId: subject,
        role: clerkRole,
      })
      .catch(() => {
        throw new ServiceUnavailableException();
      });
  }

  async createOrganizationInvitation(
    organizationId: string,
    emailAddress: string,
    role: 'MANAGER' | 'STAFF',
    inviterUserId: string,
  ) {
    return clerk()
      .organizations.createOrganizationInvitation({
        organizationId,
        emailAddress,
        role: role === 'MANAGER' ? 'org:manager' : 'org:member',
        inviterUserId,
      })
      .catch(() => {
        throw new ServiceUnavailableException();
      });
  }

  async listOrganizationInvitations(organizationId: string) {
    const response = await clerk()
      .organizations.getOrganizationInvitationList({
        organizationId,
        status: ['pending'],
        limit: 100,
      })
      .catch(() => {
        throw new ServiceUnavailableException();
      });
    return response.data;
  }

  async revokeOrganizationInvitation(
    organizationId: string,
    invitationId: string,
    requestingUserId: string,
  ) {
    return clerk()
      .organizations.revokeOrganizationInvitation({
        organizationId,
        invitationId,
        requestingUserId,
      })
      .catch(() => {
        throw new ServiceUnavailableException();
      });
  }
}
