import type { Role } from '../authorization.js';

/**
 * Registro declarativo das superfícies administrativas (bloqueador B-02 —
 * "rotas administrativas sem autorização adequada", AGENTS.md §22).
 *
 * Por que este registro existe: a autorização admin hoje mora espalhada em
 * três lugares legítimos — mount em `src/bootstrap/routes.ts`, `requireRole`
 * dentro do router da feature e checagem na camada de serviço (capability
 * engine). Nenhum lugar único dizia quais superfícies são administrativas,
 * qual o papel mínimo de cada uma e onde a guarda realmente está; foi essa
 * ausência que fez a auditoria de 2026-11-20
 * (`.agents/runs/00-auditoria-b02-rotas-admin-20261120.md`) precisar de
 * varredura manual, e é ela que permite uma rota nova nascer sem guarda sem
 * ninguém perceber.
 *
 * Este arquivo NÃO cria um terceiro sistema de permissão (B-01): a hierarquia
 * e a decisão continuam sendo `ROLE_HIERARCHY`/`hasRequiredRole` de
 * `src/lib/auth/authorization.ts`, e o middleware canônico continua sendo
 * `requireRole` de `src/shared/middlewares/requireRole.ts`. O registro só
 * nomeia as superfícies e o papel mínimo; `adminRouteGuard.ts` avalia a
 * decisão com a mesma semântica fail-closed do `requireRole`.
 *
 * Regra de manutenção: rota administrativa nova (gestão de time, módulos,
 * integrações, chaves, flags, dados pessoais, custo) entra aqui no mesmo PR
 * que a cria, com `guardLocation` apontando onde a guarda foi aplicada.
 * Superfície com `guardLocation: 'gap'` é dívida conhecida e declarada —
 * nunca um estado silencioso.
 */

export type AdminGuardLocation =
  /** `requireRole` aplicado no mount, em `src/bootstrap/routes.ts`. */
  | 'mount'
  /** `requireRole` aplicado dentro do router da feature. */
  | 'router'
  /** Autorização na camada de serviço (capability engine / elegibilidade). */
  | 'service'
  /** Sem guarda de papel hoje — dívida declarada, ver `notes`. */
  | 'gap';

export interface AdminRouteProbe {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  /** Caminho relativo ao mount, ex.: `/invite`. */
  path: string;
}

export interface AdminRouteSurface {
  /** Identificador estável, usado por `adminRouteGuard(id)`. */
  id: string;
  /** Prefixo montado em `src/bootstrap/routes.ts`. */
  mount: string;
  /** Papel mínimo (piso hierárquico) exigido nas mutações administrativas. */
  minimumRole: Role;
  guardLocation: AdminGuardLocation;
  /** Mutações representativas para teste de acesso negado (401/403). */
  probes: readonly AdminRouteProbe[];
  /** Já coberta por `tests/unit/security/admin-routes-access-denied.contract.test.ts`. */
  contractCovered: boolean;
  notes: string;
}

const surface = (entry: AdminRouteSurface): AdminRouteSurface =>
  Object.freeze({ ...entry, probes: Object.freeze([...entry.probes]) });

export const ADMIN_ROUTE_SURFACES: readonly AdminRouteSurface[] = Object.freeze([
  surface({
    id: 'team-management',
    mount: '/api/team',
    minimumRole: 'ADMIN',
    guardLocation: 'router',
    probes: [
      { method: 'post', path: '/' },
      { method: 'post', path: '/invite' },
      { method: 'put', path: '/member-1/role' },
      { method: 'delete', path: '/member-1' },
    ],
    contractCovered: true,
    notes: 'Leitura de membros para atribuição fica antes da guarda; gestão é ADMIN.',
  }),
  surface({
    id: 'module-access-management',
    mount: '/api/module-access',
    minimumRole: 'ADMIN',
    guardLocation: 'router',
    probes: [
      { method: 'put', path: '/user-1/crm' },
      { method: 'delete', path: '/user-1/crm' },
    ],
    contractCovered: true,
    notes: 'GET /me (módulos do próprio usuário) fica antes da guarda, por desenho.',
  }),
  surface({
    id: 'organization-modules-management',
    mount: '/api/organization-modules',
    minimumRole: 'ADMIN',
    guardLocation: 'router',
    probes: [
      { method: 'post', path: '/onboarding/complete' },
      { method: 'put', path: '/' },
      { method: 'delete', path: '/crm' },
    ],
    contractCovered: true,
    notes: 'Módulos do produto por organização + conclusão do setup.',
  }),
  surface({
    id: 'job-role-assignments',
    mount: '/api/job-roles',
    minimumRole: 'ADMIN',
    guardLocation: 'router',
    probes: [
      { method: 'post', path: '/assignments' },
      { method: 'delete', path: '/assignments/user-1/role-1' },
    ],
    contractCovered: true,
    notes: 'Catálogo de cargos é leitura livre autenticada; atribuição é ADMIN.',
  }),
  surface({
    id: 'api-keys-management',
    mount: '/api/api-keys',
    minimumRole: 'ADMIN',
    guardLocation: 'mount',
    probes: [
      { method: 'post', path: '/' },
      { method: 'delete', path: '/key-1' },
    ],
    contractCovered: true,
    notes: 'Guarda no mount (routes.ts), não no router — remover de lá quebra o contrato.',
  }),
  surface({
    id: 'pillar-settings-write',
    mount: '/api/settings/pillars',
    minimumRole: 'ADMIN',
    guardLocation: 'router',
    probes: [{ method: 'put', path: '/geral' }],
    contractCovered: true,
    notes: 'GET para o tenant; PUT só ADMIN.',
  }),
  surface({
    id: 'feature-flags-write',
    mount: '/api/feature-flags',
    minimumRole: 'ADMIN',
    guardLocation: 'router',
    probes: [
      { method: 'put', path: '/flag-1' },
      { method: 'delete', path: '/flag-1' },
    ],
    contractCovered: false,
    notes: 'PUT/DELETE ADMIN no router; sem probe no contrato B-02 (lacuna de teste).',
  }),
  surface({
    id: 'usage-cost-read',
    mount: '/api/usage',
    minimumRole: 'GESTOR',
    guardLocation: 'mount',
    probes: [{ method: 'get', path: '/' }],
    contractCovered: false,
    notes: 'Consumo/custo de IA da organização; guarda no mount.',
  }),
  surface({
    id: 'commercial-intelligence',
    mount: '/api/commercial-intelligence',
    minimumRole: 'GESTOR',
    guardLocation: 'mount',
    probes: [{ method: 'get', path: '/overview' }],
    contractCovered: false,
    notes: 'COMMERCIAL_INTELLIGENCE_ROLES; defesa em profundidade mount + router.',
  }),
  surface({
    id: 'copiloto-ia-management',
    mount: '/api/copiloto-ia',
    minimumRole: 'GESTOR',
    guardLocation: 'router',
    probes: [
      { method: 'post', path: '/bitrix-field-mappings' },
      { method: 'delete', path: '/bitrix-field-mappings/mapping-1' },
    ],
    contractCovered: false,
    notes:
      'Uso do copiloto é piso SDR (COPILOTO_IA_ROLES no mount); gestão do mapeamento ' +
      'Bitrix é COPILOTO_IA_MANAGEMENT_ROLES (ADMIN/GESTOR) dentro do router.',
  }),
  surface({
    id: 'lgpd-sensitive',
    mount: '/api/lgpd',
    minimumRole: 'GESTOR',
    guardLocation: 'router',
    probes: [
      { method: 'delete', path: '/titular/contact-1' },
      { method: 'get', path: '/titular/contact-1/export' },
    ],
    contractCovered: false,
    notes: 'Exclusão e dossiê de titular são ADMIN/GESTOR; opt-out de leitura é operacional.',
  }),
  surface({
    id: 'automations-management',
    mount: '/api/automations',
    minimumRole: 'GESTOR',
    guardLocation: 'router',
    probes: [
      { method: 'post', path: '/' },
      { method: 'put', path: '/auto-1' },
      { method: 'delete', path: '/auto-1' },
      { method: 'post', path: '/auto-1/dry-run' },
    ],
    contractCovered: true,
    notes: 'Configuração administrativa, não escrita comum de CRM.',
  }),
  surface({
    id: 'automations-stagnation-scan',
    mount: '/api/automations',
    minimumRole: 'ADMIN',
    guardLocation: 'router',
    probes: [{ method: 'post', path: '/stagnation-scan' }],
    contractCovered: true,
    notes: 'Varredura sem escopo de tenant de quem chama: só ADMIN.',
  }),
  surface({
    id: 'prompts-management',
    mount: '/api/prompts',
    minimumRole: 'GESTOR',
    guardLocation: 'router',
    probes: [
      { method: 'post', path: '/' },
      { method: 'put', path: '/prompt-1' },
    ],
    contractCovered: false,
    notes: 'Override de prompt do tenant é gestão; listagem é leitura autenticada.',
  }),
  surface({
    id: 'external-crm-management',
    mount: '/api/integrations/external-crm',
    minimumRole: 'GESTOR',
    guardLocation: 'router',
    probes: [
      { method: 'post', path: '/' },
      { method: 'delete', path: '/conn-1' },
      { method: 'post', path: '/conn-1/sync' },
    ],
    contractCovered: false,
    notes: 'router.use(requireRole) cobre o router inteiro; sem probe no contrato B-02.',
  }),
  surface({
    id: 'integration-connections',
    mount: '/api/integrations',
    minimumRole: 'GESTOR',
    guardLocation: 'router',
    probes: [
      { method: 'post', path: '/omie/connect' },
      { method: 'post', path: '/slack/connect' },
      { method: 'post', path: '/stripe/connect' },
    ],
    contractCovered: true,
    notes:
      'Conectar/desconectar/testar (omie, slack, stripe, birth-voice, whatsapp, bitrix) ' +
      'é managementRoles ADMIN/GESTOR em cada router; google/disconnect idem.',
  }),
  surface({
    id: 'knowledge-delete',
    mount: '/api/knowledge',
    minimumRole: 'GESTOR',
    guardLocation: 'router',
    probes: [{ method: 'delete', path: '/doc-1' }],
    contractCovered: true,
    notes: 'Escritas da base são piso SDR; exclusão é ADMIN/GESTOR.',
  }),
  surface({
    id: 'access-requests-decision',
    mount: '/api/access-requests',
    minimumRole: 'GESTOR',
    guardLocation: 'service',
    probes: [{ method: 'post', path: '/request-1/approve' }],
    contractCovered: false,
    notes:
      'Serviço bloqueia autoaprovação e exige minApproverUserRole + cargo elegível ' +
      '(authorizeCapability); piso real varia por pedido — GESTOR é o piso de referência.',
  }),
  surface({
    id: 'memory-governance',
    mount: '/api/memory',
    minimumRole: 'GESTOR',
    guardLocation: 'service',
    probes: [{ method: 'post', path: '/candidates/candidate-1/approve' }],
    contractCovered: false,
    notes: 'Decisão por elegibilidade no serviço; rollback só ADMIN/GESTOR.',
  }),
  surface({
    id: 'agent-builder-review',
    mount: '/api/agent-builder',
    minimumRole: 'GESTOR',
    guardLocation: 'service',
    probes: [{ method: 'post', path: '/proposals/proposal-1/approve' }],
    contractCovered: false,
    notes: 'isEligibleReviewer no serviço nega com 403 FORBIDDEN.',
  }),
  surface({
    id: 'agent-bus-handoffs',
    mount: '/api/agent-bus',
    minimumRole: 'SDR',
    guardLocation: 'service',
    probes: [{ method: 'post', path: '/handoff-1/accept' }],
    contractCovered: false,
    notes: 'Recebimento/cancelamento por ADMIN ou cargo do handoff, no serviço.',
  }),
  surface({
    id: 'prospecting-billable',
    mount: '/api/prospecting',
    minimumRole: 'SDR',
    guardLocation: 'router',
    probes: [
      { method: 'post', path: '/enrich' },
      { method: 'post', path: '/discover' },
    ],
    contractCovered: false,
    notes:
      'Ações faturáveis/pesadas têm piso SDR (sem VISUALIZADOR); gestão de provedores ' +
      'é ADMIN/GESTOR no mesmo router.',
  }),
  // Dívida declarada (gap): sem guarda de papel hoje.
  surface({
    id: 'intelligence-custom-tools',
    mount: '/api/intelligence',
    minimumRole: 'GESTOR',
    guardLocation: 'gap',
    probes: [
      { method: 'post', path: '/tools/custom' },
      { method: 'delete', path: '/tools/custom/tool-1' },
    ],
    contractCovered: false,
    notes:
      'GAP: criar/excluir ferramenta de IA customizada da organização não tem ' +
      'requireRole — VISUALIZADOR (somente-leitura) muta. Proposta: managementRoles ' +
      'ADMIN/GESTOR, mesmo padrão de /api/prompts. Dono: intelligence (handoff).',
  }),
  surface({
    id: 'prospecting-saved-searches-write',
    mount: '/api/prospecting',
    minimumRole: 'SDR',
    guardLocation: 'gap',
    probes: [
      { method: 'post', path: '/saved-searches' },
      { method: 'delete', path: '/saved-searches/search-1' },
    ],
    contractCovered: false,
    notes:
      'GAP documentado (ACH-05-01): POST/DELETE de busca salva sem piso — ' +
      'VISUALIZADOR cria/apaga registro da organização. Proposta: piso SDR ' +
      '(writeRoles), como /saved-searches/:id/run já tem. Dono: prospecting (handoff).',
  }),
]);

const BY_ID: ReadonlyMap<string, AdminRouteSurface> = new Map(
  ADMIN_ROUTE_SURFACES.map((entry) => [entry.id, entry]),
);

/** Busca uma superfície pelo id; `undefined` se não registrada. */
export function getAdminRouteSurface(id: string): AdminRouteSurface | undefined {
  return BY_ID.get(id);
}

/** Superfícies ainda sem guarda de papel — dívida B-02 declarada. */
export function listAdminRouteGaps(): readonly AdminRouteSurface[] {
  return ADMIN_ROUTE_SURFACES.filter((entry) => entry.guardLocation === 'gap');
}

/** Superfícies administrativas sem probe no contrato de acesso negado. */
export function listAdminSurfacesWithoutContractProbe(): readonly AdminRouteSurface[] {
  return ADMIN_ROUTE_SURFACES.filter((entry) => !entry.contractCovered);
}
