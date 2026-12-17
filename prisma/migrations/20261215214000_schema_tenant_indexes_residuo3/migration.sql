-- FIX-SCHEMA-PRISMA-3-20261215 (Pietro 11): resíduo de índices compostos tenant.
-- Somente CREATE INDEX IF NOT EXISTS (não destrutiva, idempotente).
CREATE INDEX IF NOT EXISTS "ProspectRejection_organizationId_createdAt_idx" ON "ProspectRejection"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "CopilotoConsentRecord_organizationId_createdAt_idx" ON "CopilotoConsentRecord"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "GoogleWorkspaceConnection_organizationId_createdAt_idx" ON "GoogleWorkspaceConnection"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "BitrixConnection_organizationId_createdAt_idx" ON "BitrixConnection"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "BitrixSyncRule_organizationId_active_lastRunAt_idx" ON "BitrixSyncRule"("organizationId", "active", "lastRunAt");
CREATE INDEX IF NOT EXISTS "VoiceHubConnection_organizationId_createdAt_idx" ON "VoiceHubConnection"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "SlackConnection_organizationId_createdAt_idx" ON "SlackConnection"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "StripeConnection_organizationId_createdAt_idx" ON "StripeConnection"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "OmieConnection_organizationId_createdAt_idx" ON "OmieConnection"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "ModuleAccessGrant_organizationId_userId_idx" ON "ModuleAccessGrant"("organizationId", "userId");
CREATE INDEX IF NOT EXISTS "CrmCommercialDocumentVersion_organizationId_createdAt_idx" ON "CrmCommercialDocumentVersion"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "CrmDocumentSignatureRequest_organizationId_requestedAt_idx" ON "CrmDocumentSignatureRequest"("organizationId", "requestedAt");
CREATE INDEX IF NOT EXISTS "UserJobRole_organizationId_userId_idx" ON "UserJobRole"("organizationId", "userId");
CREATE INDEX IF NOT EXISTS "ExternalCrmStageMapping_organizationId_connectionId_idx" ON "ExternalCrmStageMapping"("organizationId", "connectionId");
CREATE INDEX IF NOT EXISTS "WorkspaceSection_organizationId_layoutId_idx" ON "WorkspaceSection"("organizationId", "layoutId");
CREATE INDEX IF NOT EXISTS "WorkspaceWidget_organizationId_sectionId_idx" ON "WorkspaceWidget"("organizationId", "sectionId");
CREATE INDEX IF NOT EXISTS "Birthub360CallResult_organizationId_receivedAt_idx" ON "Birthub360CallResult"("organizationId", "receivedAt");
CREATE INDEX IF NOT EXISTS "CallAttempt_campaignId_createdAt_idx" ON "CallAttempt"("campaignId", "createdAt");
CREATE INDEX IF NOT EXISTS "CallAttempt_leadId_createdAt_idx" ON "CallAttempt"("leadId", "createdAt");
