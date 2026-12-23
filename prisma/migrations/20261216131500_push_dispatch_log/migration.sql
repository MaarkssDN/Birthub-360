-- Reposicao 16/12 (Agente 84 — Pia): log idempotente de plano de despacho push.
-- Expand-only (tabela nova), sem conteudo/PII: dedupKey unica impede envio duplicado.
-- ROLLBACK: DROP TABLE "PushDispatchLog";
CREATE TABLE IF NOT EXISTS "PushDispatchLog" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "notificationId" TEXT,
    "dedupKey" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "deviceCount" INTEGER NOT NULL DEFAULT 0,
    "deferredDeviceCount" INTEGER NOT NULL DEFAULT 0,
    "deepLink" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PushDispatchLog_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PushDispatchLog_dedupKey_key" ON "PushDispatchLog"("dedupKey");
CREATE INDEX IF NOT EXISTS "PushDispatchLog_organizationId_userId_createdAt_idx"
    ON "PushDispatchLog"("organizationId", "userId", "createdAt");
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PushDispatchLog_organizationId_fkey') THEN
        ALTER TABLE "PushDispatchLog" ADD CONSTRAINT "PushDispatchLog_organizationId_fkey"
            FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PushDispatchLog_userId_fkey') THEN
        ALTER TABLE "PushDispatchLog" ADD CONSTRAINT "PushDispatchLog_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
ALTER TABLE "PushDispatchLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PushDispatchLog" FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = current_schema()
          AND tablename = 'PushDispatchLog' AND policyname = 'tenant_isolation_policy'
    ) THEN
        CREATE POLICY tenant_isolation_policy ON "PushDispatchLog" FOR ALL
        USING (
            current_setting('app.current_tenant_id', TRUE) = "organizationId"
            OR current_setting('app.bypass_rls', TRUE) = 'on'
        );
    END IF;
END $$;
