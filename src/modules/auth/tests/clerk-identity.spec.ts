import {
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const clerkMocks = vi.hoisted(() => ({
  createClerkClient: vi.fn(),
  verifyToken: vi.fn(),
}));

vi.mock('@clerk/backend', () => clerkMocks);

import { ClerkIdentity } from '../clerk-identity.js';

describe('ClerkIdentity', () => {
  const identity = new ClerkIdentity();

  beforeEach(() => {
    vi.stubEnv('CLERK_SECRET_KEY', '');
    vi.stubEnv('CLERK_AUTHORIZED_PARTIES', '');
    clerkMocks.createClerkClient.mockReset();
    clerkMocks.verifyToken.mockReset();
  });

  afterEach(() => vi.unstubAllEnvs());

  it('fails closed when Clerk verification configuration is missing', async () => {
    vi.stubEnv('CLERK_SECRET_KEY', 'unit-test-value');

    await expect(identity.verify('unit-test-token')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(clerkMocks.verifyToken).not.toHaveBeenCalled();
  });

  it('verifies authorized parties and confirms the active Clerk session', async () => {
    vi.stubEnv('CLERK_SECRET_KEY', 'unit-test-value');
    vi.stubEnv(
      'CLERK_AUTHORIZED_PARTIES',
      ' https://shop.example.test,https://admin.example.test ',
    );
    clerkMocks.verifyToken.mockResolvedValue({
      sub: 'user_test',
      sid: 'session_test',
      azp: 'https://shop.example.test',
      o: { id: 'org_test' },
      fva: [0, 1],
    });
    const getSession = vi.fn().mockResolvedValue({
      status: 'active',
      userId: 'user_test',
    });
    clerkMocks.createClerkClient.mockReturnValue({
      sessions: { getSession },
    });

    await expect(identity.verify('unit-test-token')).resolves.toEqual({
      subject: 'user_test',
      organization: 'org_test',
      secondFactor: true,
    });
    expect(clerkMocks.verifyToken).toHaveBeenCalledWith('unit-test-token', {
      secretKey: 'unit-test-value',
      authorizedParties: [
        'https://shop.example.test',
        'https://admin.example.test',
      ],
    });
    expect(getSession).toHaveBeenCalledWith('session_test');
  });

  it.each([
    [0, true],
    [14, true],
    [15, false],
    [-1, false],
  ])('checks MFA age %i minutes', async (age, expected) => {
    vi.stubEnv('CLERK_SECRET_KEY', 'test');
    vi.stubEnv('CLERK_AUTHORIZED_PARTIES', 'https://shop.example.test');
    clerkMocks.verifyToken.mockResolvedValue({
      sub: 'u',
      sid: 's',
      azp: 'https://shop.example.test',
      fva: [0, age],
    });
    clerkMocks.createClerkClient.mockReturnValue({
      sessions: {
        getSession: vi
          .fn()
          .mockResolvedValue({ status: 'active', userId: 'u' }),
      },
    });
    expect((await identity.verify('fixture')).secondFactor).toBe(expected);
  });
  it.each([
    ['revoked', 'u'],
    ['expired', 'u'],
    ['ended', 'u'],
    ['active', 'another'],
  ])('rejects a %s session for %s', async (status, userId) => {
    vi.stubEnv('CLERK_SECRET_KEY', 'test');
    vi.stubEnv('CLERK_AUTHORIZED_PARTIES', 'https://shop.example.test');
    clerkMocks.verifyToken.mockResolvedValue({
      sub: 'u',
      sid: 's',
      azp: 'https://shop.example.test',
    });
    clerkMocks.createClerkClient.mockReturnValue({
      sessions: { getSession: vi.fn().mockResolvedValue({ status, userId }) },
    });
    await expect(identity.verify('fixture')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
  it('rejects a token whose authorized party does not match configuration', async () => {
    vi.stubEnv('CLERK_SECRET_KEY', 'unit-test-value');
    vi.stubEnv('CLERK_AUTHORIZED_PARTIES', 'https://shop.example.test');
    clerkMocks.verifyToken.mockResolvedValue({
      sub: 'user_test',
      sid: 'session_test',
      azp: 'https://other.example.test',
    });

    await expect(identity.verify('unit-test-token')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(clerkMocks.createClerkClient).not.toHaveBeenCalled();
  });

  it('rejects organization membership lookup failures without leaking provider errors', async () => {
    vi.stubEnv('CLERK_SECRET_KEY', 'unit-test-value');
    clerkMocks.createClerkClient.mockReturnValue({
      organizations: {
        getOrganizationMembershipList: vi
          .fn()
          .mockRejectedValue(new Error('provider response')),
      },
    });

    await expect(
      identity.membership('user_test', 'org_test'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('updates only the selected organization member to a supported shop role', async () => {
    vi.stubEnv('CLERK_SECRET_KEY', 'unit-test-value');
    const updateOrganizationMembership = vi.fn().mockResolvedValue({});
    clerkMocks.createClerkClient.mockReturnValue({
      organizations: { updateOrganizationMembership },
    });

    await identity.updateMembershipRole('employee_test', 'org_test', 'MANAGER');

    expect(updateOrganizationMembership).toHaveBeenCalledWith({
      organizationId: 'org_test',
      userId: 'employee_test',
      role: 'org:manager',
    });
  });

  it('sanitizes provider membership-update failures', async () => {
    vi.stubEnv('CLERK_SECRET_KEY', 'unit-test-value');
    clerkMocks.createClerkClient.mockReturnValue({
      organizations: {
        updateOrganizationMembership: vi
          .fn()
          .mockRejectedValue(new Error('provider response')),
      },
    });

    await expect(
      identity.updateMembershipRole('employee_test', 'org_test', 'STAFF'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('creates role-scoped invitations and revokes them inside the selected organization', async () => {
    vi.stubEnv('CLERK_SECRET_KEY', 'unit-test-value');
    const createOrganizationInvitation = vi
      .fn()
      .mockResolvedValue({ id: 'orginv_test' });
    const revokeOrganizationInvitation = vi
      .fn()
      .mockResolvedValue({ id: 'orginv_test' });
    clerkMocks.createClerkClient.mockReturnValue({
      organizations: {
        createOrganizationInvitation,
        revokeOrganizationInvitation,
      },
    });

    await identity.createOrganizationInvitation(
      'org_test',
      'staff@example.test',
      'STAFF',
      'owner_test',
    );
    await identity.revokeOrganizationInvitation(
      'org_test',
      'orginv_test',
      'owner_test',
    );

    expect(createOrganizationInvitation).toHaveBeenCalledWith({
      organizationId: 'org_test',
      emailAddress: 'staff@example.test',
      role: 'org:member',
      inviterUserId: 'owner_test',
    });
    expect(revokeOrganizationInvitation).toHaveBeenCalledWith({
      organizationId: 'org_test',
      invitationId: 'orginv_test',
      requestingUserId: 'owner_test',
    });
  });
});
