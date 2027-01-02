-- FIX-SCHEMA-11 (Pietro 11): CHECK de faixa em probability (0-100) e confidence (0-1).
-- NOT VALID: vale para escrita nova sem varrer/bloquear dado historico fora da faixa;
-- VALIDATE CONSTRAINT fica para depois do saneamento conferido (Vera 12/G4).
-- Guardado contra duplicidade. AccountGraphEdge.confidence e String: fora de escopo.
DO $$ DECLARE r RECORD; BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('Lead','probability',0,100),
    ('LeadStageHistory','probability',0,100),
    ('CrmPipelineStage','probability',0,100),
    ('AccountSignal','confidence',0,1),
    ('DecisionMaker','confidence',0,1),
    ('IntelligenceEvidence','confidence',0,1),
    ('EconomicRelationship','confidence',0,1),
    ('ConversationSignal','confidence',0,1),
    ('CopilotoTranscriptSegment','confidence',0,1),
    ('CopilotoInsight','confidence',0,1),
    ('CopilotoCrmFieldSuggestion','confidence',0,1),
    ('AIPendingAction','confidence',0,1),
    ('AgentExecution','confidence',0,1),
    ('AgentHandoffMessage','confidence',0,1),
    ('FlywheelFewShotExample','confidence',0,1)
  ) AS v(tbl, col, lo, hi) LOOP
    BEGIN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (%I IS NULL OR (%I >= %s AND %I <= %s)) NOT VALID',
        r.tbl, r.tbl || '_' || r.col || '_range_check', r.col, r.col, r.lo, r.col, r.hi);
    EXCEPTION WHEN duplicate_object THEN NULL; END;
  END LOOP;
END $$;
