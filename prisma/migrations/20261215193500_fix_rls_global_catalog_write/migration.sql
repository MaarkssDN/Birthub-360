-- FIX-RLS-TENANT-20261215 (Nilo 13) — escrita em catálogos globais só sob bypass explícito.
--
-- Problema: tabelas globais sem organizationId/tenantId tinham policy FOR ALL
-- USING (true) WITH CHECK (true) (20260917180000 global_catalog_policy;
-- 20261010000000 "Global Write Integration/Plan"). Qualquer sessão de tenant
-- podia INSERT/UPDATE/DELETE em catálogo de agentes/capabilities/grants,
-- Integration e Plan (preços) — escrita cross-tenant sobre metadado de todos.
--
-- Correção (não destrutiva, sem tocar dados): leitura continua aberta
-- (FOR SELECT USING (true)); escrita exige app.bypass_rls = 'on', setado só sob
-- contexto explícito de bootstrap/seed/admin com model na allowlist
-- (BYPASS_RLS_ALLOWED_MODELS em src/lib/prisma-interceptors.ts).
-- Statements explícitos (sem DO/format) para o gate estático
-- scripts/security/check-rls-coverage.ts enxergar o estado final.

ALTER TABLE "JobRole" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "JobRole" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS global_catalog_policy ON "JobRole";
DROP POLICY IF EXISTS "Global Read JobRole" ON "JobRole";
DROP POLICY IF EXISTS "Global Write JobRole" ON "JobRole";
DROP POLICY IF EXISTS global_catalog_read ON "JobRole";
DROP POLICY IF EXISTS global_catalog_write ON "JobRole";
CREATE POLICY global_catalog_read ON "JobRole" FOR SELECT USING (true);
CREATE POLICY global_catalog_write ON "JobRole" FOR ALL
  USING (current_setting('app.bypass_rls', TRUE) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', TRUE) = 'on');
ALTER TABLE "AgentDefinition" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentDefinition" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS global_catalog_policy ON "AgentDefinition";
DROP POLICY IF EXISTS "Global Read AgentDefinition" ON "AgentDefinition";
DROP POLICY IF EXISTS "Global Write AgentDefinition" ON "AgentDefinition";
DROP POLICY IF EXISTS global_catalog_read ON "AgentDefinition";
DROP POLICY IF EXISTS global_catalog_write ON "AgentDefinition";
CREATE POLICY global_catalog_read ON "AgentDefinition" FOR SELECT USING (true);
CREATE POLICY global_catalog_write ON "AgentDefinition" FOR ALL
  USING (current_setting('app.bypass_rls', TRUE) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', TRUE) = 'on');
ALTER TABLE "AgentVersion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentVersion" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS global_catalog_policy ON "AgentVersion";
DROP POLICY IF EXISTS "Global Read AgentVersion" ON "AgentVersion";
DROP POLICY IF EXISTS "Global Write AgentVersion" ON "AgentVersion";
DROP POLICY IF EXISTS global_catalog_read ON "AgentVersion";
DROP POLICY IF EXISTS global_catalog_write ON "AgentVersion";
CREATE POLICY global_catalog_read ON "AgentVersion" FOR SELECT USING (true);
CREATE POLICY global_catalog_write ON "AgentVersion" FOR ALL
  USING (current_setting('app.bypass_rls', TRUE) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', TRUE) = 'on');
ALTER TABLE "RoleAgentGrant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RoleAgentGrant" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS global_catalog_policy ON "RoleAgentGrant";
DROP POLICY IF EXISTS "Global Read RoleAgentGrant" ON "RoleAgentGrant";
DROP POLICY IF EXISTS "Global Write RoleAgentGrant" ON "RoleAgentGrant";
DROP POLICY IF EXISTS global_catalog_read ON "RoleAgentGrant";
DROP POLICY IF EXISTS global_catalog_write ON "RoleAgentGrant";
CREATE POLICY global_catalog_read ON "RoleAgentGrant" FOR SELECT USING (true);
CREATE POLICY global_catalog_write ON "RoleAgentGrant" FOR ALL
  USING (current_setting('app.bypass_rls', TRUE) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', TRUE) = 'on');
ALTER TABLE "CapabilityDefinition" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CapabilityDefinition" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS global_catalog_policy ON "CapabilityDefinition";
DROP POLICY IF EXISTS "Global Read CapabilityDefinition" ON "CapabilityDefinition";
DROP POLICY IF EXISTS "Global Write CapabilityDefinition" ON "CapabilityDefinition";
DROP POLICY IF EXISTS global_catalog_read ON "CapabilityDefinition";
DROP POLICY IF EXISTS global_catalog_write ON "CapabilityDefinition";
CREATE POLICY global_catalog_read ON "CapabilityDefinition" FOR SELECT USING (true);
CREATE POLICY global_catalog_write ON "CapabilityDefinition" FOR ALL
  USING (current_setting('app.bypass_rls', TRUE) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', TRUE) = 'on');
ALTER TABLE "AgentCapabilityGrant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentCapabilityGrant" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS global_catalog_policy ON "AgentCapabilityGrant";
DROP POLICY IF EXISTS "Global Read AgentCapabilityGrant" ON "AgentCapabilityGrant";
DROP POLICY IF EXISTS "Global Write AgentCapabilityGrant" ON "AgentCapabilityGrant";
DROP POLICY IF EXISTS global_catalog_read ON "AgentCapabilityGrant";
DROP POLICY IF EXISTS global_catalog_write ON "AgentCapabilityGrant";
CREATE POLICY global_catalog_read ON "AgentCapabilityGrant" FOR SELECT USING (true);
CREATE POLICY global_catalog_write ON "AgentCapabilityGrant" FOR ALL
  USING (current_setting('app.bypass_rls', TRUE) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', TRUE) = 'on');
ALTER TABLE "RoleCapabilityGrant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RoleCapabilityGrant" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS global_catalog_policy ON "RoleCapabilityGrant";
DROP POLICY IF EXISTS "Global Read RoleCapabilityGrant" ON "RoleCapabilityGrant";
DROP POLICY IF EXISTS "Global Write RoleCapabilityGrant" ON "RoleCapabilityGrant";
DROP POLICY IF EXISTS global_catalog_read ON "RoleCapabilityGrant";
DROP POLICY IF EXISTS global_catalog_write ON "RoleCapabilityGrant";
CREATE POLICY global_catalog_read ON "RoleCapabilityGrant" FOR SELECT USING (true);
CREATE POLICY global_catalog_write ON "RoleCapabilityGrant" FOR ALL
  USING (current_setting('app.bypass_rls', TRUE) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', TRUE) = 'on');
ALTER TABLE "Integration" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Integration" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS global_catalog_policy ON "Integration";
DROP POLICY IF EXISTS "Global Read Integration" ON "Integration";
DROP POLICY IF EXISTS "Global Write Integration" ON "Integration";
DROP POLICY IF EXISTS global_catalog_read ON "Integration";
DROP POLICY IF EXISTS global_catalog_write ON "Integration";
CREATE POLICY global_catalog_read ON "Integration" FOR SELECT USING (true);
CREATE POLICY global_catalog_write ON "Integration" FOR ALL
  USING (current_setting('app.bypass_rls', TRUE) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', TRUE) = 'on');
ALTER TABLE "Plan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Plan" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS global_catalog_policy ON "Plan";
DROP POLICY IF EXISTS "Global Read Plan" ON "Plan";
DROP POLICY IF EXISTS "Global Write Plan" ON "Plan";
DROP POLICY IF EXISTS global_catalog_read ON "Plan";
DROP POLICY IF EXISTS global_catalog_write ON "Plan";
CREATE POLICY global_catalog_read ON "Plan" FOR SELECT USING (true);
CREATE POLICY global_catalog_write ON "Plan" FOR ALL
  USING (current_setting('app.bypass_rls', TRUE) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', TRUE) = 'on');

-- ROLLBACK (manual, se necessário): DROP POLICY global_catalog_read/write nas 9 tabelas e
-- recriar as policies anteriores FOR ALL USING (true) WITH CHECK (true).
-- Classificação: restritiva de policy, sem alteração de dados ou schema.
