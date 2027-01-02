# Matriz de Cobertura de Row-Level Security (RLS) — PostgreSQL

**Gerada em:** 16/12/2026 (FIX-RLS-TENANT-5-20261215, Nilo 13) a partir do estado final das
166 migrations ordenadas × schema Prisma — mesma análise do gate
`scripts/security/check-rls-coverage.ts` (`verify:rls-coverage`, roda no CI).
Substitui a matriz manual de 22/10/2026 (11 tabelas, "100% protegidas"), que não refletia
o schema real. Não editar à mão: regenerar quando schema/migrations mudarem.

## Resumo medido

| Métrica | Valor |
|---|---|
| Models no schema | 165 |
| Tabelas tenant-bearing (organizationId/tenantId) | 140 |
| Tabelas globais/filhas sem coluna de tenant | 25 |
| Violações do gate (tenant sem ENABLE/FORCE/policy, policy true, escrita global aberta) | 0 |
| Models com cláusula `app.bypass_rls` na policy | 51 |
| Allowlist de bypass em produção (BYPASS_RLS_ALLOWED_MODELS) | 25 |
| Cláusula bypass fora da allowlist (resíduo: morta em produção, viva em fixtures) | 26 |

Resíduo bypass fora da allowlist: AiEngineSetting, Attachment, AutomationVersion, CopilotoBitrixFieldMapping, CopilotoCoachingEvaluation, CopilotoConsentRecord, CopilotoConversation, CopilotoCrmFieldSuggestion, CopilotoDealHealthSnapshot, CopilotoInsight, CopilotoTranscriptSegment, ForecastSnapshot, MarketIntelligenceCompany, MarketIntelligenceDataset, MarketIntelligenceMunicipalityMapping, Note, OmieConnection, PromptExperiment, ProspectingSearchExecution, RoleplaySession, SavedSearch, SavedView, SlackConnection, StripeConnection, ThreeCXCallEvent, VoiceCallLog.

Catálogos globais (leitura aberta, escrita só sob bypass explícito — migration
20261215193500): JobRole, AgentDefinition, AgentVersion, RoleAgentGrant,
CapabilityDefinition, AgentCapabilityGrant, RoleCapabilityGrant, Integration, Plan.
Padrão app-context (USING exige tenant setado, escrita autorizada na rota):
AiEngineSetting, FeatureFlag.

## Tabelas tenant-bearing

| Model | Tabela | Coluna | ENABLE | FORCE | Policies vigentes | Bypass |
|---|---|---|---|---|---|---|
| AccessRequest | `AccessRequest` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| AccountGraphEdge | `AccountGraphEdge` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| AccountGraphNode | `AccountGraphNode` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| AccountIntelligenceSnapshot | `AccountIntelligenceSnapshot` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| AccountRecommendation | `AccountRecommendation` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| AccountScore | `AccountScore` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| AccountSignal | `AccountSignal` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| Activity | `Activity` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| Agent | `Agent` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| AgentBuildProposal | `AgentBuildProposal` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| AgentExecution | `AgentExecution` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| AgentHandoffMessage | `AgentHandoffMessage` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| AgentMemory | `AgentMemory` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| AgentMemoryRecord | `AgentMemoryRecord` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| AgentSession | `AgentSession` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| AIGuardrailEvent | `AIGuardrailEvent` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| AILog | `AILog` | organizationId | SIM | SIM | ailog_tenant_select_policy (FOR SELECT); ailog_tenant_insert_policy (FOR INSERT); ailog_tenant_update_policy (FOR UPDATE); ailog_tenant_delete_policy (FOR DELETE) | sim |
| AIPendingAction | `AIPendingAction` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| APIKey | `APIKey` | organizationId | SIM | SIM | tenant_isolation_select (FOR SELECT); tenant_isolation_insert (FOR INSERT); tenant_isolation_update (FOR UPDATE); tenant_isolation_delete (FOR DELETE) | sim |
| ApprovalDecision | `ApprovalDecision` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| AssistantMessage | `AssistantMessage` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| Attachment | `Attachment` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| AuditLog | `AuditLog` | tenantId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| Automation | `Automation` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| AutomationVersion | `AutomationVersion` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| Birthub360CallResult | `Birthub360CallResult` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| BitrixConnection | `BitrixConnection` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| BitrixExtractionRun | `BitrixExtractionRun` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| BitrixSyncLog | `BitrixSyncLog` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| BitrixSyncRule | `BitrixSyncRule` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| BugReport | `BugReport` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| CadenceCalendarEvent | `CadenceCalendarEvent` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| CadenceRun | `CadenceRun` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| CadenceSequence | `CadenceSequence` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| CadenceTouchAttempt | `CadenceTouchAttempt` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| CallLog | `CallLog` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| CallSuppression | `CallSuppression` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| Campaign | `Campaign` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| ColdCallRun | `ColdCallRun` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| CommercialGoal | `CommercialGoal` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| Company | `Company` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| ConsentAuditChainHead | `ConsentAuditChainHead` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| ConsentAuditRecord | `ConsentAuditRecord` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| ConsentEventDetail | `ConsentEventDetail` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| ConsentPurgeTask | `ConsentPurgeTask` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| ConsentSubjectKey | `ConsentSubjectKey` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| ConsentSubjectKeyTombstone | `ConsentSubjectKeyTombstone` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| Contact | `Contact` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| ConversationSignal | `ConversationSignal` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| CopilotoBitrixFieldMapping | `CopilotoBitrixFieldMapping` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| CopilotoCoachingEvaluation | `CopilotoCoachingEvaluation` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| CopilotoConsentRecord | `CopilotoConsentRecord` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| CopilotoConversation | `CopilotoConversation` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| CopilotoCrmFieldSuggestion | `CopilotoCrmFieldSuggestion` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| CopilotoDealHealthSnapshot | `CopilotoDealHealthSnapshot` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| CopilotoInsight | `CopilotoInsight` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| CopilotoTranscriptSegment | `CopilotoTranscriptSegment` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| CrmCommercialDocument | `CrmCommercialDocument` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| CrmCommercialDocumentVersion | `CrmCommercialDocumentVersion` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| CrmDealItem | `CrmDealItem` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| CrmDocumentSignatureRequest | `CrmDocumentSignatureRequest` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| CrmPipeline | `CrmPipeline` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| CrmProduct | `CrmProduct` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| CustomAiTool | `CustomAiTool` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| DailyPlanClosing | `DailyPlanClosing` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| DataSubjectRequest | `DataSubjectRequest` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| DealClosureEvent | `DealClosureEvent` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| DecisionMaker | `DecisionMaker` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| DncList | `DncList` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| Document | `Document` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| DocumentEmbedding | `DocumentEmbedding` | tenantId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| DomainEventConsumption | `DomainEventConsumption` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| DomainEventOutbox | `DomainEventOutbox` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| EconomicRelationship | `EconomicRelationship` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| EmailMessage | `EmailMessage` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| ExternalCrmConnection | `ExternalCrmConnection` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| ExternalCrmStageMapping | `ExternalCrmStageMapping` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| ExternalCrmSyncLog | `ExternalCrmSyncLog` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| ExternalCrmSyncRule | `ExternalCrmSyncRule` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| ExternalEntityLink | `ExternalEntityLink` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| FlywheelApproachRecord | `FlywheelApproachRecord` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| FlywheelFewShotExample | `FlywheelFewShotExample` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| ForecastSnapshot | `ForecastSnapshot` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| GoogleWorkspaceConnection | `GoogleWorkspaceConnection` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| IntelligenceEvidence | `IntelligenceEvidence` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| KnowledgeChunk | `KnowledgeChunk` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| Lead | `Lead` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| LeadFieldChange | `LeadFieldChange` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| LeadStageHistory | `LeadStageHistory` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| LeadTouchpoint | `LeadTouchpoint` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| LearningCandidate | `LearningCandidate` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| MesaTratamentoTreatment | `MesaTratamentoTreatment` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| Metric | `Metric` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| ModuleAccessGrant | `ModuleAccessGrant` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| MultichannelCadenceEnrollment | `MultichannelCadenceEnrollment` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| Notification | `Notification` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| ObjectionMatrixItem | `ObjectionMatrixItem` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| OmieConnection | `OmieConnection` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| OptOutRecord | `OptOutRecord` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| OrganizationAiConsent | `OrganizationAiConsent` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| OrganizationFeatureFlag | `OrganizationFeatureFlag` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| OrganizationMemoryRecord | `OrganizationMemoryRecord` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| OrganizationWebhookEndpoint | `OrganizationWebhookEndpoint` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| PlaybookInsight | `PlaybookInsight` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| PomodoroSession | `PomodoroSession` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| Prompt | `Prompt` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| PromptExperiment | `PromptExperiment` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| Prospect | `Prospect` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| ProspectingSearchExecution | `ProspectingSearchExecution` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| ProspectRejection | `ProspectRejection` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| PublicBookingLink | `PublicBookingLink` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| PublicLeadConsent | `PublicLeadConsent` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| QualificationMatrixItem | `QualificationMatrixItem` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| RebalanceApproval | `RebalanceApproval` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| Report | `Report` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| RoleMemoryRecord | `RoleMemoryRecord` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| RoleplaySession | `RoleplaySession` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| RoleWorkspaceDefinition | `RoleWorkspaceDefinition` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| SavedSearch | `SavedSearch` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| SavedView | `SavedView` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| Setting | `Setting` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| SlackConnection | `SlackConnection` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| StripeConnection | `StripeConnection` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| SwarmAuditLog | `SwarmAuditLog` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| TemporaryCapabilityGrant | `TemporaryCapabilityGrant` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| TenantKeyEnvelope | `TenantKeyEnvelope` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| ThreeCXCallEvent | `ThreeCXCallEvent` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| ThreeCXConnection | `ThreeCXConnection` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| Transaction | `Transaction` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| User | `user` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| UserJobRole | `UserJobRole` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| VoiceCallLog | `VoiceCallLog` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| VoiceHubConnection | `VoiceHubConnection` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| Wallet | `Wallet` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| WhatsAppMessage | `WhatsAppMessage` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| WinLossAutopsyReport | `WinLossAutopsyReport` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| Workflow | `Workflow` | organizationId | SIM | SIM | tenant_isolation (FOR ALL) | não |
| WorkspaceLayout | `WorkspaceLayout` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| WorkspaceSection | `WorkspaceSection` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| WorkspaceWidget | `WorkspaceWidget` | organizationId | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |

## Tabelas globais / filhas (isolamento via pai ou catálogo)

| Model | Tabela | ENABLE | FORCE | Policies vigentes | Bypass |
|---|---|---|---|---|---|
| Account | `account` | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| AgentCapabilityGrant | `AgentCapabilityGrant` | SIM | SIM | global_catalog_read (FOR SELECT); global_catalog_write (FOR ALL) | sim |
| AgentDefinition | `AgentDefinition` | SIM | SIM | global_catalog_read (FOR SELECT); global_catalog_write (FOR ALL) | sim |
| AgentVersion | `AgentVersion` | SIM | SIM | global_catalog_read (FOR SELECT); global_catalog_write (FOR ALL) | sim |
| AiEngineSetting | `AiEngineSetting` | SIM | SIM | app_context_policy (FOR ALL) | sim |
| CallAttempt | `CallAttempt` | SIM | SIM | tenant_isolation (FOR ALL) | não |
| CapabilityDefinition | `CapabilityDefinition` | SIM | SIM | global_catalog_read (FOR SELECT); global_catalog_write (FOR ALL) | sim |
| CrmPipelineStage | `CrmPipelineStage` | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| DocumentChunk | `DocumentChunk` | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| EnrichmentLog | `EnrichmentLog` | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| FeatureFlag | `FeatureFlag` | SIM | SIM | app_context_policy (FOR ALL) | sim |
| Integration | `Integration` | SIM | SIM | global_catalog_read (FOR SELECT); global_catalog_write (FOR ALL) | sim |
| JobRole | `JobRole` | SIM | SIM | global_catalog_read (FOR SELECT); global_catalog_write (FOR ALL) | sim |
| MarketIntelligenceCompany | `MarketIntelligenceCompany` | SIM | SIM | market_intelligence_read (FOR SELECT); market_intelligence_write (FOR ALL) | sim |
| MarketIntelligenceDataset | `MarketIntelligenceDataset` | SIM | SIM | market_intelligence_read (FOR SELECT); market_intelligence_write (FOR ALL) | sim |
| MarketIntelligenceMunicipalityMapping | `MarketIntelligenceMunicipalityMapping` | SIM | SIM | market_intelligence_read (FOR SELECT); market_intelligence_write (FOR ALL) | sim |
| Note | `Note` | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| Organization | `Organization` | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| Plan | `Plan` | SIM | SIM | global_catalog_read (FOR SELECT); global_catalog_write (FOR ALL) | sim |
| RoleAgentGrant | `RoleAgentGrant` | SIM | SIM | global_catalog_read (FOR SELECT); global_catalog_write (FOR ALL) | sim |
| RoleCapabilityGrant | `RoleCapabilityGrant` | SIM | SIM | global_catalog_read (FOR SELECT); global_catalog_write (FOR ALL) | sim |
| Session | `session` | SIM | SIM | tenant_isolation_policy (FOR ALL) | sim |
| TimelineEvent | `TimelineEvent` | SIM | SIM | tenant_isolation_policy (FOR ALL) | não |
| Verification | `verification` | SIM | SIM | bypass_only_policy (FOR ALL) | sim |
| WorkflowVersion | `WorkflowVersion` | SIM | SIM | tenant_isolation (FOR ALL) | não |

## Verificação

- Gate estático: `npm run verify:rls-coverage` (CI: ci.yml e security-sbom.yml).
- Prova no banco migrado: `tests/integration/rls-ci-catalog-proof.test.ts`.
- Acesso cruzado/default-deny/catálogo: `rls-postgres-direct-enforcement`, `rls-default-deny-pool`, `rls-global-catalog-write` (tests/integration).
- Ressalva não fecha sem G4/NYX no head exato.
