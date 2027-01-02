-- FIX-SCHEMA-PRISMA-2-20261215 (Pietro 11): índices compostos tenant+tempo e rastreio.
-- Somente CREATE INDEX (não destrutiva). onDelete explícito em User.organization
-- (Restrict) e Wallet.plan (SetNull) reproduz o default atual do Prisma/Postgres,
-- sem alteração de FK nesta migration.
CREATE INDEX IF NOT EXISTS "Attachment_organizationId_createdAt_idx" ON "Attachment"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "user_organizationId_createdAt_idx" ON "user"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "AutomationVersion_organizationId_createdAt_idx" ON "AutomationVersion"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "CopilotoTranscriptSegment_organizationId_createdAt_idx" ON "CopilotoTranscriptSegment"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "CopilotoInsight_organizationId_createdAt_idx" ON "CopilotoInsight"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "CadenceTouchAttempt_organizationId_attemptedAt_idx" ON "CadenceTouchAttempt"("organizationId", "attemptedAt");
CREATE INDEX IF NOT EXISTS "DealClosureEvent_organizationId_occurredAt_idx" ON "DealClosureEvent"("organizationId", "occurredAt");
CREATE INDEX IF NOT EXISTS "SavedSearch_organizationId_createdAt_idx" ON "SavedSearch"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "ApprovalDecision_organizationId_decidedAt_idx" ON "ApprovalDecision"("organizationId", "decidedAt");
CREATE INDEX IF NOT EXISTS "CallLog_organizationId_timestamp_idx" ON "CallLog"("organizationId", "timestamp");
CREATE INDEX IF NOT EXISTS "Metric_organizationId_timestamp_idx" ON "Metric"("organizationId", "timestamp");
CREATE INDEX IF NOT EXISTS "DomainEventOutbox_organizationId_status_nextAttemptAt_idx" ON "DomainEventOutbox"("organizationId", "status", "nextAttemptAt");
CREATE INDEX IF NOT EXISTS "DomainEventOutbox_correlationId_idx" ON "DomainEventOutbox"("correlationId");
CREATE INDEX IF NOT EXISTS "SwarmAuditLog_organizationId_correlationId_idx" ON "SwarmAuditLog"("organizationId", "correlationId");
CREATE INDEX IF NOT EXISTS "SwarmAuditLog_organizationId_userId_createdAt_idx" ON "SwarmAuditLog"("organizationId", "userId", "createdAt");
