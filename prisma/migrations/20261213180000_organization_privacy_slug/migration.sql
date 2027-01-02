-- DSR Fatia 1 (Opção B): slug público da página de privacidade por organização.
-- Aditiva e nullable: orgs existentes seguem sem slug até o ADMIN definir.
ALTER TABLE "Organization" ADD COLUMN "privacySlug" TEXT;
CREATE UNIQUE INDEX "Organization_privacySlug_key" ON "Organization"("privacySlug");
