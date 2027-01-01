-- FIX-FORECAST-METAS-2-20261215: CommercialGoal.amount Float -> DECIMAL(14,2),
-- mesma precisao de ForecastSnapshot. ROUND explicito na conversao (nunca truncamento
-- silencioso); valores legados com mais de 2 casas sao arredondados uma unica vez aqui.
-- Sem CHECK amount > 0 nesta migration: linhas legadas com 0 (antes aceitas) nao podem
-- quebrar o deploy; escritas novas ja sao validadas no controller (amount > 0, <= 2 casas).
ALTER TABLE "CommercialGoal"
  ALTER COLUMN "amount" TYPE DECIMAL(14,2)
  USING ROUND("amount"::numeric, 2);
