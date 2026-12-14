-- Lote A2 (2026-12-12): convite de equipe real. Tabela nova, aditiva.
-- Token bruto nunca é gravado: só tokenHash (SHA-256).
-- ROLLBACK (manual, só sem dado a preservar): DROP TABLE "TeamInvite";

CREATE TABLE "TeamInvite" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "invitedByUserId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "acceptedByUserId" TEXT,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeamInvite_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TeamInvite_tokenHash_key" ON "TeamInvite"("tokenHash");
CREATE INDEX "TeamInvite_organizationId_createdAt_idx" ON "TeamInvite"("organizationId", "createdAt");
CREATE INDEX "TeamInvite_organizationId_email_idx" ON "TeamInvite"("organizationId", "email");

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TeamInvite_organizationId_fkey') THEN
        ALTER TABLE "TeamInvite" ADD CONSTRAINT "TeamInvite_organizationId_fkey"
            FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TeamInvite_invitedByUserId_fkey') THEN
        ALTER TABLE "TeamInvite" ADD CONSTRAINT "TeamInvite_invitedByUserId_fkey"
            FOREIGN KEY ("invitedByUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TeamInvite_acceptedByUserId_fkey') THEN
        ALTER TABLE "TeamInvite" ADD CONSTRAINT "TeamInvite_acceptedByUserId_fkey"
            FOREIGN KEY ("acceptedByUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TeamInvite_role_check') THEN
        ALTER TABLE "TeamInvite" ADD CONSTRAINT "TeamInvite_role_check"
            CHECK ("role" IN ('ADMIN', 'GESTOR', 'CLOSER', 'SDR', 'VISUALIZADOR'));
    END IF;
END $$;

ALTER TABLE "TeamInvite" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TeamInvite" FORCE ROW LEVEL SECURITY;

-- SELECT com bypass: lookup por tokenHash no aceite, antes de conhecer o
-- tenant do convite (mesmo padrão da APIKey). Escrita estritamente tenant.
DROP POLICY IF EXISTS "tenant_isolation_select" ON "TeamInvite";
DROP POLICY IF EXISTS "tenant_isolation_insert" ON "TeamInvite";
DROP POLICY IF EXISTS "tenant_isolation_update" ON "TeamInvite";
DROP POLICY IF EXISTS "tenant_isolation_delete" ON "TeamInvite";

CREATE POLICY "tenant_isolation_select" ON "TeamInvite"
  AS PERMISSIVE FOR SELECT TO public
  USING (
    "organizationId" = current_setting('app.current_tenant_id', true)
    OR current_setting('app.bypass_rls', true) = 'on'
  );

CREATE POLICY "tenant_isolation_insert" ON "TeamInvite"
  AS PERMISSIVE FOR INSERT TO public
  WITH CHECK ("organizationId" = current_setting('app.current_tenant_id', true));

CREATE POLICY "tenant_isolation_update" ON "TeamInvite"
  AS PERMISSIVE FOR UPDATE TO public
  USING ("organizationId" = current_setting('app.current_tenant_id', true))
  WITH CHECK ("organizationId" = current_setting('app.current_tenant_id', true));

CREATE POLICY "tenant_isolation_delete" ON "TeamInvite"
  AS PERMISSIVE FOR DELETE TO public
  USING ("organizationId" = current_setting('app.current_tenant_id', true));
