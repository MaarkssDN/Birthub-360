-- FIX-SCHEMA-9 (Pietro 11): Integration.provider único (catálogo global, um por provider).
-- Guardado: com duplicata prévia, emite NOTICE e não cria (saneamento = G4/dono).
DO $$
DECLARE dup INT;
BEGIN
  SELECT COUNT(*) INTO dup FROM (
    SELECT 1 FROM "Integration" GROUP BY "provider" HAVING COUNT(*) > 1) s;
  IF dup = 0 THEN
    CREATE UNIQUE INDEX IF NOT EXISTS "Integration_provider_key" ON "Integration"("provider");
  ELSE
    RAISE NOTICE 'Integration: % providers duplicados; unique NAO criado', dup;
  END IF;
END $$;
