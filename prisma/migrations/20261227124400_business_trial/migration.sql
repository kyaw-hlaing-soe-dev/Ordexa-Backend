ALTER TABLE businesses
  ADD COLUMN trial_started_at timestamptz(3),
  ADD COLUMN trial_ends_at timestamptz(3);

ALTER TABLE businesses
  ADD CONSTRAINT businesses_trial_dates_check
  CHECK (
    (trial_started_at IS NULL AND trial_ends_at IS NULL)
    OR (
      trial_started_at IS NOT NULL
      AND trial_ends_at IS NOT NULL
      AND trial_ends_at > trial_started_at
    )
  );
