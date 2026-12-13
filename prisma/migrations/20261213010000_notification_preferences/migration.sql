-- Lote Novu descartado (Agente 66 Kiko): preferências de notificação por usuário/canal.
-- Expand-only (enums + tabela nova, nenhuma coluna existente tocada). Tenant-scoped:
-- organizationId sempre não-nulo -> RLS ENABLE+FORCE com tenant_isolation_policy,
-- mesmo padrão de 20261208120000_prompt_experiment. Idempotente.
-- ROLLBACK (manual, só se nenhum dado precisar ser preservado):
--   DROP TABLE "NotificationPreference";
--   DROP TYPE "NotificationDigestFrequency"; DROP TYPE "NotificationChannel";

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'NotificationChannel') THEN
        CREATE TYPE "NotificationChannel" AS ENUM ('in_app', 'email', 'push');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'NotificationDigestFrequency') THEN
        CREATE TYPE "NotificationDigestFrequency" AS ENUM ('imediato', 'diario', 'semanal', 'desligado');
    END IF;
END $$;

CREATE TABLE "NotificationPreference" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "kind" "NotificationKind",
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "digest" "NotificationDigestFrequency" NOT NULL DEFAULT 'imediato',
    "quietHoursStart" TEXT,
    "quietHoursEnd" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "NotificationPreference_org_user_channel_kind_key"
    ON "NotificationPreference"("organizationId", "userId", "channel", "kind");
-- kind NULL (vale para todos) não colide no índice acima (NULL distinto em Postgres):
-- índice parcial garante um único registro geral por usuário/canal.
CREATE UNIQUE INDEX "NotificationPreference_org_user_channel_geral_key"
    ON "NotificationPreference"("organizationId", "userId", "channel") WHERE "kind" IS NULL;
CREATE INDEX "NotificationPreference_org_user_channel_idx"
    ON "NotificationPreference"("organizationId", "userId", "channel");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'NotificationPreference_organizationId_fkey'
    ) THEN
        ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_organizationId_fkey"
            FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'NotificationPreference_userId_fkey'
    ) THEN
        ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "NotificationPreference" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NotificationPreference" FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = current_schema()
          AND tablename = 'NotificationPreference'
          AND policyname = 'tenant_isolation_policy'
    ) THEN
        CREATE POLICY tenant_isolation_policy ON "NotificationPreference" FOR ALL
        USING (
            current_setting('app.current_tenant_id', TRUE) = "organizationId"
            OR current_setting('app.bypass_rls', TRUE) = 'on'
        );
    END IF;
END $$;
