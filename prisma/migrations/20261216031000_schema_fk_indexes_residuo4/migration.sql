-- FIX-SCHEMA-PRISMA-4 (Pietro 11): índices de FK/rastreio sem cobertura (resíduo dos 66 *Id).
-- Somente CREATE INDEX IF NOT EXISTS (não destrutiva, idempotente).
CREATE INDEX IF NOT EXISTS "AuditLog_entity_entityId_idx" ON "AuditLog"("entity", "entityId");
CREATE INDEX IF NOT EXISTS "LeadStageHistory_pipelineId_idx" ON "LeadStageHistory"("pipelineId");
CREATE INDEX IF NOT EXISTS "AILog_promptId_idx" ON "AILog"("promptId");
CREATE INDEX IF NOT EXISTS "Notification_organizationId_entityId_idx" ON "Notification"("organizationId", "entityId");
CREATE INDEX IF NOT EXISTS "CallSuppression_leadId_idx" ON "CallSuppression"("leadId");
CREATE INDEX IF NOT EXISTS "BugReport_organizationId_userId_idx" ON "BugReport"("organizationId", "userId");
CREATE INDEX IF NOT EXISTS "ThreeCXCallEvent_connectionId_idx" ON "ThreeCXCallEvent"("connectionId");
CREATE INDEX IF NOT EXISTS "AgentExecution_organizationId_correlationId_idx" ON "AgentExecution"("organizationId", "correlationId");
CREATE INDEX IF NOT EXISTS "ApprovalDecision_organizationId_approverId_idx" ON "ApprovalDecision"("organizationId", "approverId");
CREATE INDEX IF NOT EXISTS "AgentHandoffMessage_executionId_idx" ON "AgentHandoffMessage"("executionId");
CREATE INDEX IF NOT EXISTS "OrganizationAiConsent_grantedByUserId_idx" ON "OrganizationAiConsent"("grantedByUserId");
CREATE INDEX IF NOT EXISTS "AgentSession_agentId_idx" ON "AgentSession"("agentId");
CREATE INDEX IF NOT EXISTS "DataSubjectRequest_organizationId_contactId_idx" ON "DataSubjectRequest"("organizationId", "contactId");
CREATE INDEX IF NOT EXISTS "ConsentAuditRecord_organizationId_operatorUserId_idx" ON "ConsentAuditRecord"("organizationId", "operatorUserId");
CREATE INDEX IF NOT EXISTS "FlywheelFewShotExample_organizationId_dealId_idx" ON "FlywheelFewShotExample"("organizationId", "dealId");
CREATE INDEX IF NOT EXISTS "DomainEventOutbox_aggregateId_idx" ON "DomainEventOutbox"("aggregateId");
CREATE INDEX IF NOT EXISTS "DomainEventOutbox_causationId_idx" ON "DomainEventOutbox"("causationId");
CREATE INDEX IF NOT EXISTS "CadenceCalendarEvent_ownerUserId_idx" ON "CadenceCalendarEvent"("ownerUserId");
CREATE INDEX IF NOT EXISTS "AutomationVersion_editedByUserId_idx" ON "AutomationVersion"("editedByUserId");
