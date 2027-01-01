-- DEM-20261211-006(a) — PROPOSTA de migration (Nilo 13 → Vera 12). NÃO aplicada por 13 (§15: migrations são do 12).
-- Catálogos globais (sem organizationId): leitura global, escrita SÓ pelo papel dono/migrator.
-- Antes: "global_catalog_policy" FOR ALL USING (true) WITH CHECK (true) (e "Global Write Plan/Integration"):
-- qualquer tenant, conectado como prospector_app, conseguia INSERT/UPDATE/DELETE nos catálogos.
-- Só troca policies (nenhuma coluna/dado tocado); idempotente. SQL ESTÁTICO de propósito (sem DO/format):
-- scripts/security/check-rls-coverage.ts só enxerga DROP/CREATE POLICY literais.
-- PRÉ-REQUISITO operacional: seeds/scripts que gravam catálogo (scripts/seed-multi-cargo.ts,
-- scripts/import-agent-catalog.ts) devem conectar via DIRECT_URL (prospector_migrator) — ver handoff.
-- ROLLBACK (manual): recriar as policies antigas FOR ALL USING (true) WITH CHECK (true).

CREATE OR REPLACE FUNCTION app_is_platform_catalog_writer() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(
    (SELECT pg_has_role(current_user, r.oid, 'USAGE') FROM pg_roles r WHERE r.rolname = 'prospector_migrator'),
    false
  )
$$;


-- JobRole
ALTER TABLE "JobRole" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "JobRole" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "global_catalog_policy" ON "JobRole";
DROP POLICY IF EXISTS "app_context_policy" ON "JobRole";
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "JobRole";
DROP POLICY IF EXISTS "catalog_read" ON "JobRole";
DROP POLICY IF EXISTS "catalog_insert" ON "JobRole";
DROP POLICY IF EXISTS "catalog_update" ON "JobRole";
DROP POLICY IF EXISTS "catalog_delete" ON "JobRole";
CREATE POLICY catalog_read ON "JobRole" FOR SELECT USING (true);
CREATE POLICY catalog_insert ON "JobRole" FOR INSERT WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_update ON "JobRole" FOR UPDATE USING (app_is_platform_catalog_writer()) WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_delete ON "JobRole" FOR DELETE USING (app_is_platform_catalog_writer());

-- AgentDefinition
ALTER TABLE "AgentDefinition" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentDefinition" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "global_catalog_policy" ON "AgentDefinition";
DROP POLICY IF EXISTS "app_context_policy" ON "AgentDefinition";
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "AgentDefinition";
DROP POLICY IF EXISTS "catalog_read" ON "AgentDefinition";
DROP POLICY IF EXISTS "catalog_insert" ON "AgentDefinition";
DROP POLICY IF EXISTS "catalog_update" ON "AgentDefinition";
DROP POLICY IF EXISTS "catalog_delete" ON "AgentDefinition";
CREATE POLICY catalog_read ON "AgentDefinition" FOR SELECT USING (true);
CREATE POLICY catalog_insert ON "AgentDefinition" FOR INSERT WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_update ON "AgentDefinition" FOR UPDATE USING (app_is_platform_catalog_writer()) WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_delete ON "AgentDefinition" FOR DELETE USING (app_is_platform_catalog_writer());

-- AgentVersion
ALTER TABLE "AgentVersion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentVersion" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "global_catalog_policy" ON "AgentVersion";
DROP POLICY IF EXISTS "app_context_policy" ON "AgentVersion";
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "AgentVersion";
DROP POLICY IF EXISTS "catalog_read" ON "AgentVersion";
DROP POLICY IF EXISTS "catalog_insert" ON "AgentVersion";
DROP POLICY IF EXISTS "catalog_update" ON "AgentVersion";
DROP POLICY IF EXISTS "catalog_delete" ON "AgentVersion";
CREATE POLICY catalog_read ON "AgentVersion" FOR SELECT USING (true);
CREATE POLICY catalog_insert ON "AgentVersion" FOR INSERT WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_update ON "AgentVersion" FOR UPDATE USING (app_is_platform_catalog_writer()) WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_delete ON "AgentVersion" FOR DELETE USING (app_is_platform_catalog_writer());

-- RoleAgentGrant
ALTER TABLE "RoleAgentGrant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RoleAgentGrant" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "global_catalog_policy" ON "RoleAgentGrant";
DROP POLICY IF EXISTS "app_context_policy" ON "RoleAgentGrant";
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "RoleAgentGrant";
DROP POLICY IF EXISTS "catalog_read" ON "RoleAgentGrant";
DROP POLICY IF EXISTS "catalog_insert" ON "RoleAgentGrant";
DROP POLICY IF EXISTS "catalog_update" ON "RoleAgentGrant";
DROP POLICY IF EXISTS "catalog_delete" ON "RoleAgentGrant";
CREATE POLICY catalog_read ON "RoleAgentGrant" FOR SELECT USING (true);
CREATE POLICY catalog_insert ON "RoleAgentGrant" FOR INSERT WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_update ON "RoleAgentGrant" FOR UPDATE USING (app_is_platform_catalog_writer()) WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_delete ON "RoleAgentGrant" FOR DELETE USING (app_is_platform_catalog_writer());

-- CapabilityDefinition
ALTER TABLE "CapabilityDefinition" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CapabilityDefinition" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "global_catalog_policy" ON "CapabilityDefinition";
DROP POLICY IF EXISTS "app_context_policy" ON "CapabilityDefinition";
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "CapabilityDefinition";
DROP POLICY IF EXISTS "catalog_read" ON "CapabilityDefinition";
DROP POLICY IF EXISTS "catalog_insert" ON "CapabilityDefinition";
DROP POLICY IF EXISTS "catalog_update" ON "CapabilityDefinition";
DROP POLICY IF EXISTS "catalog_delete" ON "CapabilityDefinition";
CREATE POLICY catalog_read ON "CapabilityDefinition" FOR SELECT USING (true);
CREATE POLICY catalog_insert ON "CapabilityDefinition" FOR INSERT WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_update ON "CapabilityDefinition" FOR UPDATE USING (app_is_platform_catalog_writer()) WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_delete ON "CapabilityDefinition" FOR DELETE USING (app_is_platform_catalog_writer());

-- AgentCapabilityGrant
ALTER TABLE "AgentCapabilityGrant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentCapabilityGrant" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "global_catalog_policy" ON "AgentCapabilityGrant";
DROP POLICY IF EXISTS "app_context_policy" ON "AgentCapabilityGrant";
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "AgentCapabilityGrant";
DROP POLICY IF EXISTS "catalog_read" ON "AgentCapabilityGrant";
DROP POLICY IF EXISTS "catalog_insert" ON "AgentCapabilityGrant";
DROP POLICY IF EXISTS "catalog_update" ON "AgentCapabilityGrant";
DROP POLICY IF EXISTS "catalog_delete" ON "AgentCapabilityGrant";
CREATE POLICY catalog_read ON "AgentCapabilityGrant" FOR SELECT USING (true);
CREATE POLICY catalog_insert ON "AgentCapabilityGrant" FOR INSERT WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_update ON "AgentCapabilityGrant" FOR UPDATE USING (app_is_platform_catalog_writer()) WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_delete ON "AgentCapabilityGrant" FOR DELETE USING (app_is_platform_catalog_writer());

-- RoleCapabilityGrant
ALTER TABLE "RoleCapabilityGrant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RoleCapabilityGrant" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "global_catalog_policy" ON "RoleCapabilityGrant";
DROP POLICY IF EXISTS "app_context_policy" ON "RoleCapabilityGrant";
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "RoleCapabilityGrant";
DROP POLICY IF EXISTS "catalog_read" ON "RoleCapabilityGrant";
DROP POLICY IF EXISTS "catalog_insert" ON "RoleCapabilityGrant";
DROP POLICY IF EXISTS "catalog_update" ON "RoleCapabilityGrant";
DROP POLICY IF EXISTS "catalog_delete" ON "RoleCapabilityGrant";
CREATE POLICY catalog_read ON "RoleCapabilityGrant" FOR SELECT USING (true);
CREATE POLICY catalog_insert ON "RoleCapabilityGrant" FOR INSERT WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_update ON "RoleCapabilityGrant" FOR UPDATE USING (app_is_platform_catalog_writer()) WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_delete ON "RoleCapabilityGrant" FOR DELETE USING (app_is_platform_catalog_writer());

-- Plan
ALTER TABLE "Plan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Plan" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "global_catalog_policy" ON "Plan";
DROP POLICY IF EXISTS "app_context_policy" ON "Plan";
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "Plan";
DROP POLICY IF EXISTS "Global Read Plan" ON "Plan";
DROP POLICY IF EXISTS "Global Write Plan" ON "Plan";
DROP POLICY IF EXISTS "catalog_read" ON "Plan";
DROP POLICY IF EXISTS "catalog_insert" ON "Plan";
DROP POLICY IF EXISTS "catalog_update" ON "Plan";
DROP POLICY IF EXISTS "catalog_delete" ON "Plan";
CREATE POLICY catalog_read ON "Plan" FOR SELECT USING (true);
CREATE POLICY catalog_insert ON "Plan" FOR INSERT WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_update ON "Plan" FOR UPDATE USING (app_is_platform_catalog_writer()) WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_delete ON "Plan" FOR DELETE USING (app_is_platform_catalog_writer());

-- Integration
ALTER TABLE "Integration" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Integration" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "global_catalog_policy" ON "Integration";
DROP POLICY IF EXISTS "app_context_policy" ON "Integration";
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "Integration";
DROP POLICY IF EXISTS "Global Read Integration" ON "Integration";
DROP POLICY IF EXISTS "Global Write Integration" ON "Integration";
DROP POLICY IF EXISTS "catalog_read" ON "Integration";
DROP POLICY IF EXISTS "catalog_insert" ON "Integration";
DROP POLICY IF EXISTS "catalog_update" ON "Integration";
DROP POLICY IF EXISTS "catalog_delete" ON "Integration";
CREATE POLICY catalog_read ON "Integration" FOR SELECT USING (true);
CREATE POLICY catalog_insert ON "Integration" FOR INSERT WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_update ON "Integration" FOR UPDATE USING (app_is_platform_catalog_writer()) WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_delete ON "Integration" FOR DELETE USING (app_is_platform_catalog_writer());
