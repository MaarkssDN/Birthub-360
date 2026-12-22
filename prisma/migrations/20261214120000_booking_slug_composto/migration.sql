-- Unicidade composta do slug de booking (Otto 45, ressalva G4 Silas):
-- o slug deixa de ser único global e passa a ser único por organização,
-- permitindo o mesmo slug em organizações diferentes. Aditiva no sentido
-- de não apagar dados: nenhum link existente viola o índice composto,
-- pois o índice global anterior era mais restritivo.
DROP INDEX IF EXISTS "PublicBookingLink_slug_key";

CREATE UNIQUE INDEX IF NOT EXISTS "PublicBookingLink_organizationId_slug_key"
    ON "PublicBookingLink"("organizationId", "slug");
