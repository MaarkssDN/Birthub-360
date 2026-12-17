-- FIX-SCHEMA-8 (Pietro 11): buracos de unicidade com NULL / flag default.
-- Setting: @@unique([organizationId, userId, key]) não impede duplicata quando
-- organizationId e/ou userId são NULL (NULLs distintos no Postgres).
-- SavedView: nada impede dois isDefault=true para o mesmo (userId, funnel).
-- Guardado: se já houver duplicata, NÃO cria o índice e emite NOTICE com a
-- contagem (decisão de saneamento é do G4/dono), em vez de falhar o deploy
-- ou apagar dado. Sem duplicata, cria o único parcial.
DO $$
DECLARE dup INT;
BEGIN
  SELECT COUNT(*) INTO dup FROM (
    SELECT 1 FROM "Setting" WHERE "organizationId" IS NULL AND "userId" IS NULL
    GROUP BY "key" HAVING COUNT(*) > 1) s;
  IF dup = 0 THEN
    CREATE UNIQUE INDEX IF NOT EXISTS "Setting_global_key_unique" ON "Setting"("key")
      WHERE "organizationId" IS NULL AND "userId" IS NULL;
  ELSE RAISE NOTICE 'Setting global: % chaves duplicadas; indice parcial NAO criado', dup; END IF;

  SELECT COUNT(*) INTO dup FROM (
    SELECT 1 FROM "Setting" WHERE "organizationId" IS NOT NULL AND "userId" IS NULL
    GROUP BY "organizationId", "key" HAVING COUNT(*) > 1) s;
  IF dup = 0 THEN
    CREATE UNIQUE INDEX IF NOT EXISTS "Setting_org_key_unique" ON "Setting"("organizationId", "key")
      WHERE "organizationId" IS NOT NULL AND "userId" IS NULL;
  ELSE RAISE NOTICE 'Setting org: % duplicatas; indice parcial NAO criado', dup; END IF;

  SELECT COUNT(*) INTO dup FROM (
    SELECT 1 FROM "Setting" WHERE "organizationId" IS NULL AND "userId" IS NOT NULL
    GROUP BY "userId", "key" HAVING COUNT(*) > 1) s;
  IF dup = 0 THEN
    CREATE UNIQUE INDEX IF NOT EXISTS "Setting_user_key_unique" ON "Setting"("userId", "key")
      WHERE "organizationId" IS NULL AND "userId" IS NOT NULL;
  ELSE RAISE NOTICE 'Setting user: % duplicatas; indice parcial NAO criado', dup; END IF;

  SELECT COUNT(*) INTO dup FROM (
    SELECT 1 FROM "SavedView" WHERE "isDefault" = true
    GROUP BY "userId", "funnel" HAVING COUNT(*) > 1) s;
  IF dup = 0 THEN
    CREATE UNIQUE INDEX IF NOT EXISTS "SavedView_default_per_user_funnel_unique"
      ON "SavedView"("userId", "funnel") WHERE "isDefault" = true;
  ELSE RAISE NOTICE 'SavedView default: % duplicatas; indice parcial NAO criado', dup; END IF;
END $$;
