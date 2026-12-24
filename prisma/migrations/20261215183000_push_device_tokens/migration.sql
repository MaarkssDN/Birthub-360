-- FIX-PUSH-MOBILE-20261215 (Agente 84 — Pia): registro de device token de push
-- por tenant/usuário. Expand-only (tabela nova). Token cifrado em repouso
-- (tokenEncrypted enc:v1) e localizado por hash único global (tokenHash):
-- um aparelho pertence a um dono por vez. Envio FCM/APNS NÃO faz parte desta
-- migração — exige credencial/serviço externo e sender próprio.
-- ROLLBACK (manual, só se nenhum dado precisar ser preservado):
--   DROP TABLE "PushDeviceToken";

CREATE TABLE IF NOT EXISTS "PushDeviceToken" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "tokenEncrypted" TEXT NOT NULL,
    "appVersion" TEXT,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PushDeviceToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PushDeviceToken_tokenHash_key"
    ON "PushDeviceToken"("tokenHash");
CREATE INDEX IF NOT EXISTS "PushDeviceToken_organizationId_userId_idx"
    ON "PushDeviceToken"("organizationId", "userId");
CREATE INDEX IF NOT EXISTS "PushDeviceToken_userId_lastSeenAt_idx"
    ON "PushDeviceToken"("userId", "lastSeenAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'PushDeviceToken_organizationId_fkey'
    ) THEN
        ALTER TABLE "PushDeviceToken" ADD CONSTRAINT "PushDeviceToken_organizationId_fkey"
            FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'PushDeviceToken_userId_fkey'
    ) THEN
        ALTER TABLE "PushDeviceToken" ADD CONSTRAINT "PushDeviceToken_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "user"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- RLS no mesmo padrão das demais tabelas com tenant (Notification/Automation).
ALTER TABLE "PushDeviceToken" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PushDeviceToken" FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = current_schema()
          AND tablename = 'PushDeviceToken'
          AND policyname = 'tenant_isolation_policy'
    ) THEN
        CREATE POLICY tenant_isolation_policy ON "PushDeviceToken" FOR ALL
        USING (
            current_setting('app.current_tenant_id', TRUE) = "organizationId"
            OR current_setting('app.bypass_rls', TRUE) = 'on'
        );
    END IF;
END $$;
