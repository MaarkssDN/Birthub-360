-- FIX-SCHEMA-13 (Pietro 11): CHECK de ordem temporal (NOT VALID, guardado).
-- Fim >= inicio nas execucoes/conversas; expiracao > criacao onde ha createdAt.
DO $$ DECLARE r RECORD; BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('MarketIntelligenceDataset','finishedAt','startedAt'),
    ('PromptExperiment','endedAt','startedAt'),
    ('CopilotoConversation','endedAt','startedAt'),
    ('ProspectingSearchExecution','finishedAt','startedAt')
  ) AS v(tbl, later, earlier) LOOP
    BEGIN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (%I IS NULL OR %I IS NULL OR %I >= %I) NOT VALID',
        r.tbl, r.tbl || '_date_order_check', r.later, r.earlier, r.later, r.earlier);
    EXCEPTION WHEN duplicate_object THEN NULL; END;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
    ('AccountIntelligenceSnapshot'), ('TemporaryCapabilityGrant'),
    ('AgentHandoffMessage'), ('APIKey')
  ) AS v(tbl) LOOP
    BEGIN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK ("expiresAt" IS NULL OR "expiresAt" > "createdAt") NOT VALID',
        r.tbl, r.tbl || '_expires_after_created_check');
    EXCEPTION WHEN duplicate_object THEN NULL; END;
  END LOOP;
END $$;
