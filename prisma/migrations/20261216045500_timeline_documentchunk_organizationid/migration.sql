-- FIX-SCHEMA-PRISMA-5 (Pietro 11): organizationId denormalizado em TimelineEvent e
-- DocumentChunk (filhos sem chave de tenant própria). Nullable na transição:
-- coluna + FK + backfill do pai + trigger de preenchimento quando NULL.
-- NOT NULL e policy RLS direta são passos futuros guardados (Vera 12 / Nilo 13).
ALTER TABLE "TimelineEvent" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "DocumentChunk" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;

UPDATE "TimelineEvent" te SET "organizationId" = l."organizationId"
FROM "Lead" l WHERE l."id" = te."leadId" AND te."organizationId" IS NULL;
UPDATE "DocumentChunk" dc SET "organizationId" = d."organizationId"
FROM "Document" d WHERE d."id" = dc."documentId" AND dc."organizationId" IS NULL;

DO $$ BEGIN
  ALTER TABLE "TimelineEvent" ADD CONSTRAINT "TimelineEvent_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "DocumentChunk" ADD CONSTRAINT "DocumentChunk_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "TimelineEvent_organizationId_createdAt_idx" ON "TimelineEvent"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "DocumentChunk_organizationId_documentId_idx" ON "DocumentChunk"("organizationId", "documentId");

CREATE OR REPLACE FUNCTION fill_timeline_event_organization() RETURNS trigger AS $$
BEGIN
  IF NEW."organizationId" IS NULL THEN
    SELECT "organizationId" INTO NEW."organizationId" FROM "Lead" WHERE "id" = NEW."leadId";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS timeline_event_fill_organization ON "TimelineEvent";
CREATE TRIGGER timeline_event_fill_organization
  BEFORE INSERT OR UPDATE OF "leadId", "organizationId" ON "TimelineEvent"
  FOR EACH ROW EXECUTE FUNCTION fill_timeline_event_organization();

CREATE OR REPLACE FUNCTION fill_document_chunk_organization() RETURNS trigger AS $$
BEGIN
  IF NEW."organizationId" IS NULL THEN
    SELECT "organizationId" INTO NEW."organizationId" FROM "Document" WHERE "id" = NEW."documentId";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS document_chunk_fill_organization ON "DocumentChunk";
CREATE TRIGGER document_chunk_fill_organization
  BEFORE INSERT OR UPDATE OF "documentId", "organizationId" ON "DocumentChunk"
  FOR EACH ROW EXECUTE FUNCTION fill_document_chunk_organization();
