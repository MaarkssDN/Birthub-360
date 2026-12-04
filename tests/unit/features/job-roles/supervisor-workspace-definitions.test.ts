import { describe, expect, it } from 'vitest';
import {
  JOB_ROLE_CATALOG,
  JOB_ROLE_CODES,
  isJobRoleCode,
} from '@/config/job-role-catalog';
import { CAPABILITY_CODES } from '@/config/capability-catalog';
import {
  getSupervisorProfile,
  ROLE_SUPERVISOR_PROFILES,
  type SupervisorStopCondition,
} from '@/features/job-roles/config/role-supervisor-profiles';
import {
  getWorkspaceDefinition,
  ROLE_WORKSPACE_DEFINITIONS,
  type WorkspaceWidgetKey,
} from '@/features/job-roles/config/role-workspace-definitions';
import { TAB_META } from '@/components/layout/tabMeta';

// ONDA-023 P2 / PEND-173 — role-supervisor-profiles.ts e role-workspace-definitions.ts
// estavam 0% cobertos. São módulos de DADO com invariantes de governança reais
// (nunca capability inventada, nunca rota nova, nunca self-approval, PIPELINE !=
// FORECAST): estes testes travam exatamente essas invariantes — não são asserts
// triviais de "objeto existe".

const VALID_STOP_CONDITIONS: SupervisorStopCondition[] = [
  'APPROVAL_REQUIRED',
  'DENIED',
  'FAILED',
];
const VALID_WIDGET_KEYS: WorkspaceWidgetKey[] = [
  'mission',
  'kpis',
  'agentGroups',
  'quickActions',
  'navigation',
];
const TAB_KEYS = new Set(Object.keys(TAB_META));

describe('ROLE_SUPERVISOR_PROFILES — cobertura dos 12 cargos', () => {
  it('existe exatamente um perfil para cada JobRoleCode do catálogo vivo', () => {
    expect(JOB_ROLE_CODES).toHaveLength(12);
    expect(Object.keys(ROLE_SUPERVISOR_PROFILES).sort()).toEqual([...JOB_ROLE_CODES].sort());
    for (const code of JOB_ROLE_CODES) {
      expect(getSupervisorProfile(code)?.jobRoleCode).toBe(code);
    }
    expect(getSupervisorProfile('CARGO_INEXISTENTE')).toBeUndefined();
  });

  it('todo perfil tem missão = descrição real do catálogo e capabilities válidas do catálogo', () => {
    for (const entry of JOB_ROLE_CATALOG) {
      const profile = ROLE_SUPERVISOR_PROFILES[entry.code];
      expect(profile.mission).toBe(entry.description);
      expect(profile.mission.length).toBeGreaterThan(0);
      // Regra do módulo: "nunca uma capability inventada" — toda preferredCapability
      // precisa existir em CAPABILITY_CATALOG.
      expect(profile.preferredCapabilities.length).toBeGreaterThan(0);
      expect(new Set(profile.preferredCapabilities).size).toBe(
        profile.preferredCapabilities.length,
      );
      for (const cap of profile.preferredCapabilities) {
        expect(CAPABILITY_CODES).toContain(cap);
      }
    }
  });

  it('nenhum perfil permite self-approval: onApprovalRequired é sempre ESCALATE_TO_HUMAN', () => {
    for (const code of JOB_ROLE_CODES) {
      const { escalationPolicy, stopConditions } = ROLE_SUPERVISOR_PROFILES[code];
      expect(escalationPolicy.onApprovalRequired).toBe('ESCALATE_TO_HUMAN');
      expect(['ESCALATE_TO_HUMAN', 'STOP']).toContain(escalationPolicy.onFailure);
      expect(isJobRoleCode(escalationPolicy.notifyRole)).toBe(true);
      // Todo supervisor precisa parar para humano em APPROVAL_REQUIRED — sem isso
      // uma capability REQUEST/SOURCE_REQUIRED travaria a missão para sempre.
      expect(stopConditions).toContain('APPROVAL_REQUIRED');
      for (const cond of stopConditions) {
        expect(VALID_STOP_CONDITIONS).toContain(cond);
      }
    }
  });

  it('limites de execução são positivos e categorias de agente não-vazias', () => {
    for (const code of JOB_ROLE_CODES) {
      const profile = ROLE_SUPERVISOR_PROFILES[code];
      expect(Number.isInteger(profile.maxSteps)).toBe(true);
      expect(profile.maxSteps).toBeGreaterThanOrEqual(1);
      expect(Number.isInteger(profile.maxParallelTasks)).toBe(true);
      expect(profile.maxParallelTasks).toBeGreaterThanOrEqual(1);
      expect(profile.allowedAgentCategories.length).toBeGreaterThan(0);
      expect(new Set(profile.allowedAgentCategories).size).toBe(
        profile.allowedAgentCategories.length,
      );
    }
  });

  it('capacidades bloqueadas por fonte/ferramenta futura PERMANECEM visíveis (não somem do perfil)', () => {
    // billing.read/reconcile são SOURCE_REQUIRED; contract.generate/signature.request
    // são FUTURE_TOOL. O comentário do módulo exige que o bloqueio apareça no
    // resultado do supervisor — remover da lista esconderia a pendência real.
    const receita = ROLE_SUPERVISOR_PROFILES.RECEITA_FATURAMENTO;
    expect(receita.preferredCapabilities).toEqual(
      expect.arrayContaining(['billing.read', 'billing.reconcile']),
    );
    const contratos = ROLE_SUPERVISOR_PROFILES.CONTRATOS_ASSINATURA;
    expect(contratos.preferredCapabilities).toEqual(
      expect.arrayContaining(['contract.generate', 'signature.request']),
    );
  });

  it('REVENUE_INTELLIGENCE: PIPELINE != FORECAST — as 4 capabilities distintas e maxSteps=3 deliberado', () => {
    const profile = ROLE_SUPERVISOR_PROFILES.REVENUE_INTELLIGENCE;
    expect(profile.maxSteps).toBe(3);
    expect(profile.preferredCapabilities).toEqual([
      'pipeline.read',
      'pipeline.analyze',
      'forecast.read',
      'forecast.explain',
    ]);
    // As duas famílias nunca se misturam: exatamente 2 pipeline + 2 forecast.
    expect(profile.preferredCapabilities.filter((c) => c.startsWith('pipeline.'))).toHaveLength(2);
    expect(profile.preferredCapabilities.filter((c) => c.startsWith('forecast.'))).toHaveLength(2);
  });
});

describe('ROLE_WORKSPACE_DEFINITIONS — cobertura dos 12 cargos', () => {
  it('existe exatamente uma definição para cada JobRoleCode do catálogo', () => {
    expect(Object.keys(ROLE_WORKSPACE_DEFINITIONS).sort()).toEqual([...JOB_ROLE_CODES].sort());
    for (const code of JOB_ROLE_CODES) {
      expect(getWorkspaceDefinition(code)?.jobRoleCode).toBe(code);
    }
    expect(getWorkspaceDefinition('CARGO_INEXISTENTE')).toBeUndefined();
  });

  it('homeWidgets usa exatamente o vocabulário fixo de 5 seções, sem duplicatas', () => {
    for (const code of JOB_ROLE_CODES) {
      const { homeWidgets } = ROLE_WORKSPACE_DEFINITIONS[code];
      expect(homeWidgets.length).toBe(VALID_WIDGET_KEYS.length);
      expect(new Set(homeWidgets).size).toBe(homeWidgets.length);
      for (const widget of homeWidgets) {
        expect(VALID_WIDGET_KEYS).toContain(widget);
      }
    }
  });

  it('modules e quickActions apontam somente para TabType reais já roteados (nunca rota nova)', () => {
    for (const code of JOB_ROLE_CODES) {
      const def = ROLE_WORKSPACE_DEFINITIONS[code];
      expect(def.modules.length).toBeGreaterThan(0);
      expect(new Set(def.modules).size).toBe(def.modules.length);
      for (const mod of def.modules) {
        expect(TAB_KEYS.has(mod)).toBe(true);
      }
      expect(def.quickActions.length).toBeGreaterThan(0);
      for (const action of def.quickActions) {
        expect(action.label.trim().length).toBeGreaterThan(0);
        // quick action nunca aponta para módulo fora da lista do próprio cargo.
        expect(def.modules).toContain(action.moduleKey);
        expect(TAB_KEYS.has(action.moduleKey)).toBe(true);
      }
    }
  });

  it('SDR usa o mesmo destino do perfil restrito de sidebar (daily-plan/crm/calendar)', () => {
    // Invariante documentada no módulo: não é coincidência, é o mesmo cargo do dia a dia.
    expect(ROLE_WORKSPACE_DEFINITIONS.SDR.modules).toEqual([
      'daily-plan',
      'crm',
      'calendar',
    ]);
  });
});
