-- PR #567 (AI eval / A-B de prompts): tabela PromptExperiment (model adicionado em
-- prisma/schema.prisma sem migração). Expand-only (tabela nova, nenhuma coluna existente tocada).
-- Tenant-scoped: organizationId sempre não-nulo -> RLS ENABLE+FORCE com policy tenant_isolation_policy
-- no mesmo padrão de 20260820110000_ai_guardrail_event. Idempotente (IF NOT EXISTS / blocos DO).
-- ROLLBACK (manual, só se nenhum dado precisar ser preservado): DROP TABLE "PromptExperiment";

CREATE TABLE IF NOT EXISTS "PromptExperiment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "agentRole" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "winningVariantId" TEXT,
    "variants" JSONB NOT NULL DEFAULT '[]',
    "metrics" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PromptExperiment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "PromptExperiment_organizationId_createdAt_idx" ON "PromptExperiment"("organizationId", "createdAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'PromptExperiment_organizationId_fkey'
    ) THEN
        ALTER TABLE "PromptExperiment" ADD CONSTRAINT "PromptExperiment_organizationId_fkey"
            FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "PromptExperiment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PromptExperiment" FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = current_schema()
          AND tablename = 'PromptExperiment'
          AND policyname = 'tenant_isolation_policy'
    ) THEN
        CREATE POLICY tenant_isolation_policy ON "PromptExperiment" FOR ALL
        USING (
            current_setting('app.current_tenant_id', TRUE) = "organizationId"
            OR current_setting('app.bypass_rls', TRUE) = 'on'
        );
    END IF;
END $$;
