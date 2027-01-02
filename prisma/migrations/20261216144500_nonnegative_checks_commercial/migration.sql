-- FIX-SCHEMA-12 (Pietro 11): CHECK de nao-negatividade comercial (NOT VALID).
-- Fora de escopo declarado: Lead.amount/CommercialGoal.amount (frente da Sofia 46),
-- Wallet.balanceCents (saldo pode dever), Transaction.amountCents (signed por design).
DO $$ DECLARE r RECORD; BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('CrmProduct','price','>= 0'), ('CrmProduct','cost','>= 0'),
    ('CrmDealItem','quantity','> 0'), ('CrmDealItem','unitPrice','>= 0'),
    ('CrmDealItem','total','>= 0'),
    ('CrmCommercialDocument','subtotal','>= 0'),
    ('CrmCommercialDocument','discount','>= 0'),
    ('CrmCommercialDocument','total','>= 0'),
    ('AILog','cost','>= 0'), ('Plan','priceCents','>= 0')
  ) AS v(tbl, col, op) LOOP
    BEGIN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (%I IS NULL OR %I %s) NOT VALID',
        r.tbl, r.tbl || '_' || r.col || '_nonnegative_check', r.col, r.col, r.op);
    EXCEPTION WHEN duplicate_object THEN NULL; END;
  END LOOP;
END $$;
