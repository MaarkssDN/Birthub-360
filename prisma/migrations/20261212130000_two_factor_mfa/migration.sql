-- Lote A1 (2026-12-12): MFA TOTP via plugin twoFactor do Better Auth.
-- Aditiva: coluna nova com default + tabela nova.
-- ROLLBACK (manual): DROP TABLE "twoFactor";
--   ALTER TABLE "user" DROP COLUMN "twoFactorEnabled";

ALTER TABLE "user" ADD COLUMN "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "twoFactor" (
    "id" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "backupCodes" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT true,
    "failedVerificationCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),

    CONSTRAINT "twoFactor_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "twoFactor_userId_idx" ON "twoFactor"("userId");

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'twoFactor_userId_fkey') THEN
        ALTER TABLE "twoFactor" ADD CONSTRAINT "twoFactor_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "twoFactor" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "twoFactor" FORCE ROW LEVEL SECURITY;

-- Só o contexto de autenticação (bypass_rls de /api/auth) acessa segredos de
-- MFA; nenhum contexto de tenant lê/escreve esta tabela diretamente.
DROP POLICY IF EXISTS "auth_bypass_only" ON "twoFactor";
CREATE POLICY "auth_bypass_only" ON "twoFactor"
  AS PERMISSIVE FOR ALL TO public
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
