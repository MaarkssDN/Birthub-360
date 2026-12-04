-- Allow bypass_rls ONLY for SELECT on APIKey (verifyApiKey lookup in apiKey.middleware.ts).
-- INSERT, UPDATE, and DELETE remain strictly tenant-scoped.
DROP POLICY IF EXISTS "tenant_isolation" ON "APIKey";
DROP POLICY IF EXISTS "tenant_isolation_select" ON "APIKey";
DROP POLICY IF EXISTS "tenant_isolation_insert" ON "APIKey";
DROP POLICY IF EXISTS "tenant_isolation_update" ON "APIKey";
DROP POLICY IF EXISTS "tenant_isolation_delete" ON "APIKey";

CREATE POLICY "tenant_isolation_select" ON "APIKey"
  AS PERMISSIVE FOR SELECT TO public
  USING (
    "organizationId" = current_setting('app.current_tenant_id', true)
    OR current_setting('app.bypass_rls', true) = 'on'
  );

CREATE POLICY "tenant_isolation_insert" ON "APIKey"
  AS PERMISSIVE FOR INSERT TO public
  WITH CHECK ("organizationId" = current_setting('app.current_tenant_id', true));

CREATE POLICY "tenant_isolation_update" ON "APIKey"
  AS PERMISSIVE FOR UPDATE TO public
  USING ("organizationId" = current_setting('app.current_tenant_id', true))
  WITH CHECK ("organizationId" = current_setting('app.current_tenant_id', true));

CREATE POLICY "tenant_isolation_delete" ON "APIKey"
  AS PERMISSIVE FOR DELETE TO public
  USING ("organizationId" = current_setting('app.current_tenant_id', true));
