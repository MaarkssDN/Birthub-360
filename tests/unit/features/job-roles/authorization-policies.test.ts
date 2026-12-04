import { describe, expect, it, vi, beforeEach } from 'vitest';
import { prisma } from '@/lib/prisma';
import {
  APPROVAL_POLICIES,
  CAPABILITY_CATEGORY_MAP,
  getAccessRequestCategory,
  getApprovalPolicy,
  isEligibleApprover,
  resolveAutoApproval,
} from '@/features/job-roles/config/access-request-policy';
import {
  isEligibleReviewer,
  MIN_REVIEWER_USER_ROLE,
  RISK_REVIEW_DIMENSIONS,
} from '@/features/job-roles/config/agent-builder-policy';
import {
  DEFAULT_HANDOFF_TTL_MINUTES,
  isHandoffLoop,
  MAX_HANDOFF_DEPTH,
  MAX_HANDOFF_STEPS_PER_MISSION,
} from '@/features/job-roles/config/agent-bus-policy';
import {
  isEligibleDecider,
  minDeciderUserRole,
  requiresHumanDecision,
  resolveMemoryAutoApproval,
} from '@/features/job-roles/config/memory-policy';
import { CAPABILITY_CATALOG } from '@/config/capability-catalog';
import {
  authorizeCapability,
  type CapabilityAuthorizationActor,
} from '@/features/job-roles/services/capabilityAuthorization.service';

// ONDA-023 / GAP-ONDA008-04 — job-roles tinha 14% statements / 2.2% branches.
// Metade do módulo é política PURA e determinística (matrizes de aprovação,
// handoff, memória, builder) — testada aqui sem banco. A outra metade é o
// motor authorizeCapability (fail-closed em 13 etapas) — testado com prisma
// mockado, priorizando TODOS os caminhos de negação e um caminho PERMIT.

vi.mock('@/lib/prisma', () => ({
  prisma: {
    userJobRole: { findFirst: vi.fn() },
    agentDefinition: { findUnique: vi.fn() },
    roleAgentGrant: { findUnique: vi.fn() },
    capabilityDefinition: { findUnique: vi.fn() },
    agentCapabilityGrant: { findUnique: vi.fn() },
    roleCapabilityGrant: { findUnique: vi.fn() },
    temporaryCapabilityGrant: { findMany: vi.fn() },
  },
}));

// ─────────────────────────────────────────────────────────────────────────────
// Políticas puras — access-request (PROMPT 7)
// ─────────────────────────────────────────────────────────────────────────────

describe('access-request-policy — MATRIZ de aprovação', () => {
  it('toda categoria exige humano EXCETO READ_CONSULTA (única autoApprove)', () => {
    for (const [cat, policy] of Object.entries(APPROVAL_POLICIES)) {
      if (cat === 'READ_CONSULTA') {
        expect(policy.autoApprove).toBe(true);
        expect(policy.requiresHuman).toBe(false);
      } else {
        expect(policy.autoApprove).toBe(false);
        expect(policy.requiresHuman).toBe(true);
      }
    }
  });

  it('auto-aprovação de READ_CONSULTA só vale para capability LOW risk', () => {
    expect(resolveAutoApproval('READ_CONSULTA', 'LOW')).toBe(true);
    expect(resolveAutoApproval('READ_CONSULTA', 'MEDIUM')).toBe(false);
    expect(resolveAutoApproval('READ_CONSULTA', 'HIGH')).toBe(false);
    expect(resolveAutoApproval('DEAL_CHANGES', 'LOW')).toBe(false);
  });

  it('toda capability do catálogo canônico tem categoria mapeada', () => {
    for (const entry of CAPABILITY_CATALOG) {
      expect(getAccessRequestCategory(entry.code), entry.code).toBeDefined();
    }
  });

  it('categorias sensíveis exigem piso alto: FINANCEIRO/ASSINATURA >= GESTOR', () => {
    expect(getApprovalPolicy('FINANCEIRO').minApproverUserRole).toBe('GESTOR');
    expect(getApprovalPolicy('ASSINATURA').minApproverUserRole).toBe('GESTOR');
    expect(getApprovalPolicy('HANDOFF_OPERACIONAL').minApproverUserRole).toBe('CLOSER');
    // BITRIX_CONFIG: sem restrição de JobRole — qualquer GESTOR+ aprova.
    expect(getApprovalPolicy('BITRIX_CONFIG').eligibleApproverJobRoles).toBeUndefined();
  });

  it('isEligibleApprover: piso de UserRole E cargo elegível quando exigido', () => {
    // HANDOFF_OPERACIONAL exige CLOSER+ e um dos cargos comerciais.
    expect(isEligibleApprover('HANDOFF_OPERACIONAL', 'SDR', 'COORDENADOR_COMERCIAL')).toBe(false); // UserRole baixo
    expect(isEligibleApprover('HANDOFF_OPERACIONAL', 'CLOSER', null)).toBe(false); // sem JobRole elegível
    expect(isEligibleApprover('HANDOFF_OPERACIONAL', 'CLOSER', 'SDR')).toBe(false); // cargo não elegível
    expect(isEligibleApprover('HANDOFF_OPERACIONAL', 'GESTOR', 'GERENTE_COMERCIAL')).toBe(true);
    // Papel desconhecido → nível 0 → negado (fail-closed).
    expect(isEligibleApprover('READ_CONSULTA', 'ROBOT', null)).toBe(false);
    // READ_CONSULTA: piso VISUALIZADOR, sem restrição de cargo.
    expect(isEligibleApprover('READ_CONSULTA', 'VISUALIZADOR', null)).toBe(true);
    expect(isEligibleApprover('READ_CONSULTA', 'ADMIN', 'QUALQUER')).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Políticas puras — agent-builder (PROMPT 10)
// ─────────────────────────────────────────────────────────────────────────────

describe('agent-builder-policy', () => {
  it('revisão de build proposal exige GESTOR+ (mesmo piso de memória sensível)', () => {
    expect(MIN_REVIEWER_USER_ROLE).toBe('GESTOR');
    expect(isEligibleReviewer('SDR')).toBe(false);
    expect(isEligibleReviewer('CLOSER')).toBe(false);
    expect(isEligibleReviewer('GESTOR')).toBe(true);
    expect(isEligibleReviewer('ADMIN')).toBe(true);
    expect(isEligibleReviewer('')).toBe(false);
  });

  it('as 9 dimensões de EVALS são exatamente as do contrato', () => {
    expect(RISK_REVIEW_DIMENSIONS).toEqual([
      'groundedness',
      'evidenceCoverage',
      'forbiddenCapability',
      'hallucinatedNumbers',
      'tenantIsolation',
      'unsafeWrite',
      'promptInjection',
      'missingSource',
      'rollbackVersion',
    ]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Políticas puras — agent-bus / handoffs (PROMPT 8)
// ─────────────────────────────────────────────────────────────────────────────

describe('agent-bus-policy — loop guard e orçamentos', () => {
  it('isHandoffLoop detecta ciclo de tamanho 1 (toAgent === fromAgent)', () => {
    expect(isHandoffLoop('AGENTE_A', 'AGENTE_A', [])).toBe(true);
  });

  it('isHandoffLoop detecta retorno a qualquer ancestral (toAgent ou fromAgent)', () => {
    // A -> B -> C ; C tenta devolver para A ou para B (ancestrais por qualquer papel)
    expect(isHandoffLoop('AGENTE_A', 'AGENTE_C', ['AGENTE_A', 'AGENTE_B', 'AGENTE_C'])).toBe(true);
    expect(isHandoffLoop('AGENTE_B', 'AGENTE_C', ['AGENTE_A', 'AGENTE_B', 'AGENTE_C'])).toBe(true);
    // Destino novo, fora da cadeia → permitido
    expect(isHandoffLoop('AGENTE_D', 'AGENTE_C', ['AGENTE_A', 'AGENTE_B', 'AGENTE_C'])).toBe(false);
  });

  it('orçamentos são finitos e positivos (loop infinito estruturalmente impossível)', () => {
    expect(MAX_HANDOFF_DEPTH).toBeGreaterThan(0);
    expect(MAX_HANDOFF_STEPS_PER_MISSION).toBeGreaterThan(MAX_HANDOFF_DEPTH);
    expect(DEFAULT_HANDOFF_TTL_MINUTES).toBeGreaterThan(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Políticas puras — memória governada (PROMPT 9)
// ─────────────────────────────────────────────────────────────────────────────

describe('memory-policy — categorias sensíveis', () => {
  it('as 8 categorias sensíveis exigem decisão humana; OPERATIONAL não', () => {
    for (const cat of [
      'PRICING',
      'DISCOUNT',
      'FORECAST_RULE',
      'CONTRACT',
      'FINANCE',
      'COMPLIANCE',
      'WRITE_AUTOMATION',
      'CAPABILITY',
    ] as const) {
      expect(requiresHumanDecision(cat), cat).toBe(true);
      expect(minDeciderUserRole(cat), cat).toBe('GESTOR');
    }
    expect(requiresHumanDecision('OPERATIONAL')).toBe(false);
    expect(minDeciderUserRole('OPERATIONAL')).toBe('SDR');
  });

  it('auto-aprovação de memória: SÓ OPERATIONAL e SÓ sem revisão manual de PII', () => {
    expect(resolveMemoryAutoApproval('OPERATIONAL', false)).toBe(true);
    expect(resolveMemoryAutoApproval('OPERATIONAL', true)).toBe(false);
    for (const cat of ['PRICING', 'FINANCE', 'CAPABILITY'] as const) {
      expect(resolveMemoryAutoApproval(cat, false), cat).toBe(false);
    }
  });

  it('isEligibleDecider respeita o piso por categoria', () => {
    expect(isEligibleDecider('PRICING', 'SDR')).toBe(false); // sensível exige GESTOR+
    expect(isEligibleDecider('PRICING', 'GESTOR')).toBe(true);
    expect(isEligibleDecider('OPERATIONAL', 'SDR')).toBe(true);
    expect(isEligibleDecider('OPERATIONAL', 'VISUALIZADOR')).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Motor authorizeCapability — fail-closed etapa por etapa
// ─────────────────────────────────────────────────────────────────────────────

const ACTOR: CapabilityAuthorizationActor = {
  userId: 'user-1',
  organizationId: 'org-a',
  userRole: 'SDR',
};

function mockHappyPathPrisma(overrides?: {
  capability?: Record<string, unknown>;
  roleAgentGrant?: Record<string, unknown> | null;
  roleCapabilityGrant?: Record<string, unknown> | null;
  agentCapabilityGrant?: Record<string, unknown> | null;
}) {
  vi.mocked(prisma.userJobRole.findFirst).mockResolvedValue({
    jobRole: { id: 'jr-1', code: 'SDR', isActive: true },
  } as never);
  vi.mocked(prisma.agentDefinition.findUnique).mockResolvedValue({
    id: 'agent-1',
    code: 'sdr-agent',
    name: 'SDR Agent',
    isActive: true,
  } as never);
  vi.mocked(prisma.roleAgentGrant.findUnique).mockResolvedValue(
    (overrides?.roleAgentGrant === undefined
      ? { isActive: true, accessLevel: 'EXECUTE' }
      : overrides.roleAgentGrant) as never,
  );
  vi.mocked(prisma.capabilityDefinition.findUnique).mockResolvedValue(
    (overrides?.capability ?? {
      id: 'cap-1',
      code: 'lead.read',
      name: 'Ler lead',
      isActive: true,
      actionType: 'READ',
      riskLevel: 'LOW',
      requiresApprovalByDefault: false,
      domain: 'CRM',
    }) as never,
  );
  vi.mocked(prisma.agentCapabilityGrant.findUnique).mockResolvedValue(
    (overrides?.agentCapabilityGrant === undefined
      ? { isActive: true }
      : overrides.agentCapabilityGrant) as never,
  );
  vi.mocked(prisma.roleCapabilityGrant.findUnique).mockResolvedValue(
    (overrides?.roleCapabilityGrant === undefined
      ? { isActive: true, accessLevel: 'EXECUTE', requiresApproval: false }
      : overrides.roleCapabilityGrant) as never,
  );
  vi.mocked(prisma.temporaryCapabilityGrant.findMany).mockResolvedValue([]);
}

describe('authorizeCapability — negações fail-closed', () => {
  beforeEach(() => vi.clearAllMocks());

  it('actor sem identidade completa → NO_JOB_ROLE sem tocar no banco', async () => {
    const d = await authorizeCapability({
      actor: { userId: '', organizationId: 'org-a', userRole: 'SDR' },
      agentCode: 'a',
      capabilityCode: 'lead.read',
    });
    expect(d.allowed).toBe(false);
    expect(d.reason).toBe('NO_JOB_ROLE');
    expect(vi.mocked(prisma.userJobRole.findFirst)).not.toHaveBeenCalled();
  });

  it('sem JobRole principal ativo → NO_JOB_ROLE', async () => {
    vi.mocked(prisma.userJobRole.findFirst).mockResolvedValue(null);
    const d = await authorizeCapability({
      actor: ACTOR,
      agentCode: 'a',
      capabilityCode: 'lead.read',
    });
    expect(d.reason).toBe('NO_JOB_ROLE');
  });

  it('JobRole inativo → INACTIVE_JOB_ROLE', async () => {
    vi.mocked(prisma.userJobRole.findFirst).mockResolvedValue({
      jobRole: { id: 'jr-1', code: 'SDR', isActive: false },
    } as never);
    const d = await authorizeCapability({
      actor: ACTOR,
      agentCode: 'a',
      capabilityCode: 'lead.read',
    });
    expect(d.reason).toBe('INACTIVE_JOB_ROLE');
  });

  it('agente inexistente → UNKNOWN_AGENT; agente inativo → INACTIVE_AGENT', async () => {
    vi.mocked(prisma.userJobRole.findFirst).mockResolvedValue({
      jobRole: { id: 'jr-1', code: 'SDR', isActive: true },
    } as never);
    vi.mocked(prisma.agentDefinition.findUnique).mockResolvedValueOnce(null);
    expect(
      (
        await authorizeCapability({ actor: ACTOR, agentCode: 'ghost', capabilityCode: 'lead.read' })
      ).reason,
    ).toBe('UNKNOWN_AGENT');

    vi.mocked(prisma.agentDefinition.findUnique).mockResolvedValueOnce({
      id: 'a1',
      code: 'x',
      name: 'x',
      isActive: false,
    } as never);
    expect(
      (
        await authorizeCapability({ actor: ACTOR, agentCode: 'x', capabilityCode: 'lead.read' })
      ).reason,
    ).toBe('INACTIVE_AGENT');
  });

  it('cargo sem grant do agente → AGENT_NOT_GRANTED_TO_ROLE', async () => {
    mockHappyPathPrisma({ roleAgentGrant: null });
    const d = await authorizeCapability({
      actor: ACTOR,
      agentCode: 'sdr-agent',
      capabilityCode: 'lead.read',
    });
    expect(d.reason).toBe('AGENT_NOT_GRANTED_TO_ROLE');
    expect(d.agent?.code).toBe('sdr-agent');
  });

  it('accessLevel DISCOVER no grant do agente → DISCOVER_ONLY', async () => {
    mockHappyPathPrisma({ roleAgentGrant: { isActive: true, accessLevel: 'DISCOVER' } });
    const d = await authorizeCapability({
      actor: ACTOR,
      agentCode: 'sdr-agent',
      capabilityCode: 'lead.read',
    });
    expect(d.reason).toBe('DISCOVER_ONLY');
  });

  it('accessLevel READ + capability WRITE → READ_ONLY_ACCESS', async () => {
    mockHappyPathPrisma({
      roleAgentGrant: { isActive: true, accessLevel: 'READ' },
      capability: {
        id: 'cap-2',
        code: 'lead.update',
        name: 'Atualizar lead',
        isActive: true,
        actionType: 'WRITE',
        riskLevel: 'MEDIUM',
        requiresApprovalByDefault: false,
      },
    });
    const d = await authorizeCapability({
      actor: ACTOR,
      agentCode: 'sdr-agent',
      capabilityCode: 'lead.update',
    });
    expect(d.reason).toBe('READ_ONLY_ACCESS');
  });

  it('UserRole abaixo do mínimo da ação → USER_ROLE_FORBIDDEN', async () => {
    // capability ADMIN exige GESTOR+; ator é SDR.
    mockHappyPathPrisma({
      capability: {
        id: 'cap-admin',
        code: 'bitrix.configure',
        name: 'Configurar Bitrix',
        isActive: true,
        actionType: 'ADMIN',
        riskLevel: 'CRITICAL',
        requiresApprovalByDefault: false,
      },
    });
    const d = await authorizeCapability({
      actor: ACTOR,
      agentCode: 'sdr-agent',
      capabilityCode: 'bitrix.configure',
    });
    expect(d.reason).toBe('USER_ROLE_FORBIDDEN');
  });

  it('agente sem grant da capability → CAPABILITY_NOT_GRANTED_TO_AGENT', async () => {
    mockHappyPathPrisma({ agentCapabilityGrant: null });
    const d = await authorizeCapability({
      actor: ACTOR,
      agentCode: 'sdr-agent',
      capabilityCode: 'lead.read',
    });
    expect(d.reason).toBe('CAPABILITY_NOT_GRANTED_TO_AGENT');
  });

  it('cargo sem grant da capability → CAPABILITY_NOT_GRANTED_TO_ROLE', async () => {
    mockHappyPathPrisma({ roleCapabilityGrant: null });
    const d = await authorizeCapability({
      actor: ACTOR,
      agentCode: 'sdr-agent',
      capabilityCode: 'lead.read',
    });
    expect(d.reason).toBe('CAPABILITY_NOT_GRANTED_TO_ROLE');
  });

  it('binding não-VERIFIED/indisponível → TOOL_UNAVAILABLE/SOURCE_REQUIRED/FUTURE_TOOL', async () => {
    // signature.request: binding FUTURE_TOOL/UNVERIFIED no catálogo real.
    mockHappyPathPrisma({
      capability: {
        id: 'cap-sig',
        code: 'signature.request',
        name: 'Solicitar assinatura',
        isActive: true,
        actionType: 'WRITE',
        riskLevel: 'CRITICAL',
        requiresApprovalByDefault: false,
      },
    });
    const d = await authorizeCapability({
      actor: { ...ACTOR, userRole: 'GESTOR' },
      agentCode: 'sdr-agent',
      capabilityCode: 'signature.request',
    });
    expect(d.reason).toBe('FUTURE_TOOL');
    expect(d.toolAvailable).toBe(false);
  });

  it('capability HIGH/CRITICAL com binding VERIFIED → APPROVAL_REQUIRED (humano obrigatório)', async () => {
    // deal.update é HIGH e tem binding VERIFIED+available no catálogo real.
    mockHappyPathPrisma({
      capability: {
        id: 'cap-deal',
        code: 'deal.update',
        name: 'Atualizar negócio',
        isActive: true,
        actionType: 'WRITE',
        riskLevel: 'HIGH',
        requiresApprovalByDefault: false,
      },
    });
    const d = await authorizeCapability({
      actor: ACTOR,
      agentCode: 'sdr-agent',
      capabilityCode: 'deal.update',
    });
    expect(d.reason).toBe('APPROVAL_REQUIRED');
    expect(d.requiresApproval).toBe(true);
  });

  it('REQUEST sem TemporaryCapabilityGrant → CROSS_ROLE_REQUEST_REQUIRED', async () => {
    mockHappyPathPrisma({
      roleCapabilityGrant: { isActive: true, accessLevel: 'REQUEST', requiresApproval: false },
    });
    const d = await authorizeCapability({
      actor: ACTOR,
      agentCode: 'sdr-agent',
      capabilityCode: 'lead.read',
    });
    expect(d.reason).toBe('CROSS_ROLE_REQUEST_REQUIRED');
    expect(d.requiresApproval).toBe(true);
  });
});

describe('authorizeCapability — caminho PERMIT', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lead.read (READ/LOW, binding VERIFIED) com todos os grants → PERMITTED', async () => {
    mockHappyPathPrisma();
    const d = await authorizeCapability({
      actor: ACTOR,
      agentCode: 'sdr-agent',
      capabilityCode: 'lead.read',
    });
    expect(d.allowed).toBe(true);
    expect(d.reason).toBe('PERMITTED');
    expect(d.temporaryGrantId).toBeNull();
    expect(d.toolCode).toBe('crm.lead-usecases.find-by-id');
    expect(d.bindingVerification).toBe('VERIFIED');
    expect(d.agent?.code).toBe('sdr-agent');
    expect(d.capability?.code).toBe('lead.read');
  });

  it('ADMIN não pula etapas: grants ausentes negam mesmo com userRole ADMIN', async () => {
    mockHappyPathPrisma({ roleAgentGrant: null });
    const d = await authorizeCapability({
      actor: { ...ACTOR, userRole: 'ADMIN' },
      agentCode: 'sdr-agent',
      capabilityCode: 'lead.read',
    });
    expect(d.allowed).toBe(false);
    expect(d.reason).toBe('AGENT_NOT_GRANTED_TO_ROLE');
  });
});
