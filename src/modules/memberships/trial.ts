export const TRIAL_DURATION_DAYS = 7;

export function createTrialDates(startedAt = new Date()) {
  return {
    trialStartedAt: startedAt,
    trialEndsAt: new Date(
      startedAt.getTime() + TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000,
    ),
  };
}

export function isTrialExpired(
  trialEndsAt: Date | null | undefined,
  now = new Date(),
) {
  return trialEndsAt != null && trialEndsAt.getTime() <= now.getTime();
}
