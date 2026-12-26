import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { ClerkIdentity } from '../../auth/index.js';
import {
  WorkspaceRepository,
  type WorkspaceMembership,
} from '../repositories/workspace.repository.js';

@Injectable()
export class WorkspaceService {
  constructor(
    @Inject(ClerkIdentity)
    private readonly identity: Pick<ClerkIdentity, 'profile' | 'membership'>,
    @Inject(WorkspaceRepository)
    private readonly workspaces: Pick<
      WorkspaceRepository,
      'synchronize' | 'findSession'
    >,
  ) {}

  async sync(subject: string, organization?: string) {
    const identity = await this.loadIdentity(subject, organization);
    await this.persistIdentity(subject, organization, identity);
    return this.me(subject, organization);
  }

  async register(subject: string, organization?: string) {
    if (!organization) throw new ForbiddenException();
    const identity = await this.loadIdentity(subject, organization);
    if (identity.membership?.role !== 'OWNER') throw new ForbiddenException();
    await this.persistIdentity(subject, organization, identity);

    const session = await this.me(subject, organization);
    const business = session.data.businesses[0];
    if (!business) throw new ForbiddenException();
    return { data: business };
  }

  private async loadIdentity(
    subject: string,
    organization?: string,
  ): Promise<{
    profile: Awaited<ReturnType<ClerkIdentity['profile']>> & { email: string };
    membership: WorkspaceMembership | null;
  }> {
    const profile = await this.identity.profile(subject);
    if (
      !profile.email ||
      !profile.emailVerified ||
      profile.banned ||
      profile.locked
    )
      throw new ForbiddenException();

    const membership: WorkspaceMembership | null = organization
      ? await this.identity.membership(subject, organization)
      : null;
    if (organization && !membership) throw new ForbiddenException();

    return { profile: { ...profile, email: profile.email }, membership };
  }

  private async persistIdentity(
    subject: string,
    organization: string | undefined,
    identity: {
      profile: Awaited<ReturnType<ClerkIdentity['profile']>> & {
        email: string;
      };
      membership: WorkspaceMembership | null;
    },
  ) {
    await this.workspaces.synchronize({
      subject,
      email: identity.profile.email,
      displayName: identity.profile.displayName || identity.profile.email,
      organization,
      membership: identity.membership,
    });
  }

  async me(subject: string, organization?: string) {
    const user = await this.workspaces.findSession(subject, organization);
    if (!user || user.status !== 'ACTIVE') throw new ForbiddenException();

    const businesses = user.memberships.map((membership) => ({
      id: membership.businessId,
      name: membership.business.name,
      role: membership.role,
      currency: 'MMK',
      timezone: 'Asia/Yangon',
      language: 'my',
      slug: membership.businessId,
      organizationId: membership.business.clerkOrgId,
      trialEndsAt: membership.business.trialEndsAt?.toISOString() ?? null,
    }));
    return {
      data: {
        user: {
          id: user.id,
          displayName: user.displayName,
          email: user.email,
        },
        businesses,
        capabilities: Object.fromEntries(
          businesses.map((business) => [
            business.id,
            business.role === 'STAFF'
              ? ['dashboard', 'checkout']
              : ['dashboard', 'orders', 'customers', 'products', 'analytics'],
          ]),
        ),
      },
    };
  }

  async list(subject: string, organization?: string) {
    return { data: (await this.me(subject, organization)).data.businesses };
  }
}
