-- Populated installations require a verified archive and separate controlled evacuation.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE marketing_evidence, saved_marketing_plans, performance_snapshots, ai_jobs IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM marketing_evidence)
    OR EXISTS (SELECT FROM saved_marketing_plans)
    OR EXISTS (SELECT FROM performance_snapshots)
    OR EXISTS (SELECT FROM ai_jobs) THEN
    RAISE EXCEPTION 'Retirement blocked: archive, restore, verify and evacuate retired records before migration';
  END IF;
END $$;
DROP TABLE marketing_evidence, saved_marketing_plans, performance_snapshots, ai_jobs;
DROP TYPE "MarketingEvidenceSource", "SavedMarketingPlanStatus", "PerformanceSource", "PerformancePeriod", "AiJobStatus", "AiFeature";
COMMIT;
