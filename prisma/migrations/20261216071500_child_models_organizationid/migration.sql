-- FIX-SCHEMA-7 (Pietro 11): organizationId denormalizado nos filhos restantes sem
-- chave de tenant (Note, EnrichmentLog, CrmPipelineStage, WorkflowVersion, CallAttempt).
-- Nullable na transição + backfill do pai + FK guardada + trigger de preenchimento.
-- NOT NULL/RLS direta: passo futuro guardado (Vera 12/Nilo 13).
ALTER TABLE "Note" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "EnrichmentLog" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "CrmPipelineStage" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "WorkflowVersion" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "CallAttempt" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;

UPDATE "Note" n SET "organizationId" = COALESCE(
  (SELECT "organizationId" FROM "Lead" WHERE "id" = n."leadId"),
  (SELECT "organizationId" FROM "Company" WHERE "id" = n."companyId"),
  (SELECT "organizationId" FROM "Contact" WHERE "id" = n."contactId"))
WHERE n."organizationId" IS NULL;
UPDATE "EnrichmentLog" e SET "organizationId" = c."organizationId" FROM "Company" c
  WHERE c."id" = e."companyId" AND e."organizationId" IS NULL;
UPDATE "CrmPipelineStage" s SET "organizationId" = p."organizationId" FROM "CrmPipeline" p
  WHERE p."id" = s."pipelineId" AND s."organizationId" IS NULL;
UPDATE "WorkflowVersion" w SET "organizationId" = wf."organizationId" FROM "Workflow" wf
  WHERE wf."id" = w."workflowId" AND w."organizationId" IS NULL;
UPDATE "CallAttempt" ca SET "organizationId" = cp."organizationId" FROM "Campaign" cp
  WHERE cp."id" = ca."campaignId" AND ca."organizationId" IS NULL;

DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['Note','EnrichmentLog','CrmPipelineStage','WorkflowVersion','CallAttempt'] LOOP
    BEGIN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE', t, t || '_organizationId_fkey');
    EXCEPTION WHEN duplicate_object THEN NULL; END;
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS "Note_organizationId_createdAt_idx" ON "Note"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "EnrichmentLog_organizationId_createdAt_idx" ON "EnrichmentLog"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "CrmPipelineStage_organizationId_pipelineId_sortOrder_idx" ON "CrmPipelineStage"("organizationId", "pipelineId", "sortOrder");
CREATE INDEX IF NOT EXISTS "WorkflowVersion_organizationId_publishedAt_idx" ON "WorkflowVersion"("organizationId", "publishedAt");
CREATE INDEX IF NOT EXISTS "CallAttempt_organizationId_createdAt_idx" ON "CallAttempt"("organizationId", "createdAt");

CREATE OR REPLACE FUNCTION fill_note_organization() RETURNS trigger AS $$
BEGIN
  IF NEW."organizationId" IS NULL THEN
    NEW."organizationId" := COALESCE(
      (SELECT "organizationId" FROM "Lead" WHERE "id" = NEW."leadId"),
      (SELECT "organizationId" FROM "Company" WHERE "id" = NEW."companyId"),
      (SELECT "organizationId" FROM "Contact" WHERE "id" = NEW."contactId"));
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS note_fill_organization ON "Note";
CREATE TRIGGER note_fill_organization BEFORE INSERT OR UPDATE OF "leadId", "companyId", "contactId", "organizationId"
  ON "Note" FOR EACH ROW EXECUTE FUNCTION fill_note_organization();

CREATE OR REPLACE FUNCTION fill_child_organization() RETURNS trigger AS $$
BEGIN
  IF NEW."organizationId" IS NULL THEN
    IF TG_TABLE_NAME = 'EnrichmentLog' THEN
      SELECT "organizationId" INTO NEW."organizationId" FROM "Company" WHERE "id" = NEW."companyId";
    ELSIF TG_TABLE_NAME = 'CrmPipelineStage' THEN
      SELECT "organizationId" INTO NEW."organizationId" FROM "CrmPipeline" WHERE "id" = NEW."pipelineId";
    ELSIF TG_TABLE_NAME = 'WorkflowVersion' THEN
      SELECT "organizationId" INTO NEW."organizationId" FROM "Workflow" WHERE "id" = NEW."workflowId";
    ELSIF TG_TABLE_NAME = 'CallAttempt' THEN
      SELECT "organizationId" INTO NEW."organizationId" FROM "Campaign" WHERE "id" = NEW."campaignId";
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS enrichment_log_fill_organization ON "EnrichmentLog";
CREATE TRIGGER enrichment_log_fill_organization BEFORE INSERT OR UPDATE OF "companyId", "organizationId"
  ON "EnrichmentLog" FOR EACH ROW EXECUTE FUNCTION fill_child_organization();
DROP TRIGGER IF EXISTS crm_pipeline_stage_fill_organization ON "CrmPipelineStage";
CREATE TRIGGER crm_pipeline_stage_fill_organization BEFORE INSERT OR UPDATE OF "pipelineId", "organizationId"
  ON "CrmPipelineStage" FOR EACH ROW EXECUTE FUNCTION fill_child_organization();
DROP TRIGGER IF EXISTS workflow_version_fill_organization ON "WorkflowVersion";
CREATE TRIGGER workflow_version_fill_organization BEFORE INSERT OR UPDATE OF "workflowId", "organizationId"
  ON "WorkflowVersion" FOR EACH ROW EXECUTE FUNCTION fill_child_organization();
DROP TRIGGER IF EXISTS call_attempt_fill_organization ON "CallAttempt";
CREATE TRIGGER call_attempt_fill_organization BEFORE INSERT OR UPDATE OF "campaignId", "organizationId"
  ON "CallAttempt" FOR EACH ROW EXECUTE FUNCTION fill_child_organization();
