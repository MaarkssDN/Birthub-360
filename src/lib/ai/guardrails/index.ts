/**
 * Guardrails de IA - Index
 * Exporta todas as funções de validação e redação
 */
export { detectPII, type GuardrailResult, PIISchema, redactPII } from './pii.guard.js';
export { detectToxicity, redactToxicity, type ToxicityResult } from './toxicity.guard.js';
export {
  fenceUntrustedPromptField,
  type IndirectPromptInjectionVerdict,
  inspectIndirectPromptInjection,
} from './input.filter.js';
export {
  buildUntrustedContext,
  sanitizeSystemInstruction,
  UNTRUSTED_FIELD_SYSTEM_NOTICE,
  type UntrustedPromptValue,
} from './prompt-isolation.js';
export {
  observePii,
  summarizeObservations,
  PII_OBSERVATION_MAX_CHARS,
  type PiiObservationOptions,
  type PiiObservationReport,
  type PiiObservationSummary,
} from './pii-observation.js';
export {
  assessEnforceCriteria,
  enforceExternalPilot,
  ENFORCE_PILOT_MAX_CHARS,
  ENFORCE_PILOT_REQUIRED_SHADOW_DAYS,
  type EnforceCriteriaInput,
  type EnforcePilotOptions,
  type EnforcePilotResult,
} from './pii-enforce-pilot.js';
export {
  runShadowDay,
  runShadowWeek,
  type ShadowDayReport,
  type ShadowWeekReport,
} from './pii-shadow-daily.js';
export {
  appendShadowLedgerEntry,
  assessShadowLedger,
  meetsShadowCriteria,
  type ShadowLedgerAssessment,
  type ShadowLedgerEntry,
} from './pii-shadow-ledger.js';
export { renderParecerDraft, type ParecerDraftInput } from './pii-parecer-draft.js';
