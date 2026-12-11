// scripts/security/rls-policy-analysis.ts
//
// Análise ESTÁTICA do ESTADO FINAL de RLS/policies resultante das migrations (DEM-20261211-014).
// Reproduz, em ordem, ENABLE/DISABLE/FORCE/NO FORCE, CREATE/DROP POLICY e RENAME TO, e devolve por
// tabela: RLS habilitado, FORCE e as policies vigentes com suas expressões USING / WITH CHECK.
// Pura (recebe o SQL concatenado em ordem de migration) para ser testável com SQL sintético.

export interface PolicyState {
  name: string;
  command: string;
  using: string | null;
  withCheck: string | null;
}

export interface TableRlsState {
  enabled: boolean;
  forced: boolean;
  policies: Map<string, PolicyState>;
}

const ident = String.raw`(?:"([^"]+)"|(\w+))`;
const EVENT_RE = new RegExp(
  [
    String.raw`ALTER\s+TABLE\s+(?:ONLY\s+)?(?:IF\s+EXISTS\s+)?${ident}\s+(ENABLE|DISABLE|NO\s+FORCE|FORCE)\s+ROW\s+LEVEL\s+SECURITY`,
    String.raw`ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?${ident}\s+RENAME\s+TO\s+${ident}`,
    String.raw`DROP\s+POLICY\s+(?:IF\s+EXISTS\s+)?${ident}\s+ON\s+${ident}`,
    String.raw`CREATE\s+POLICY\s+${ident}\s+ON\s+${ident}([^;]*)`,
  ].join('|'),
  'gi',
);

export function stripSqlComments(sql: string): string {
  return sql.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

function pick(...parts: Array<string | undefined>): string {
  return parts.find((p) => p !== undefined) ?? '';
}

// Extrai o conteúdo de `KEYWORD ( ... )` respeitando parênteses aninhados.
function extractParenthesised(body: string, keyword: 'USING' | 'WITH CHECK'): string | null {
  const m = new RegExp(String.raw`\b${keyword.replace(' ', String.raw`\s+`)}\s*\(`, 'i').exec(body);
  if (!m) return null;
  let depth = 1;
  let i = m.index + m[0].length;
  const start = i;
  for (; i < body.length && depth > 0; i += 1) {
    if (body[i] === '(') depth += 1;
    else if (body[i] === ')') depth -= 1;
  }
  return body.slice(start, i - 1).replace(/\s+/g, ' ').trim();
}

export function parsePolicyBody(name: string, rest: string): PolicyState {
  const cmd = /\bFOR\s+(ALL|SELECT|INSERT|UPDATE|DELETE)\b/i.exec(rest);
  return {
    name,
    command: (cmd?.[1] ?? 'ALL').toUpperCase(),
    using: extractParenthesised(rest, 'USING'),
    withCheck: extractParenthesised(rest, 'WITH CHECK'),
  };
}

export function analyzeRlsState(sql: string): Map<string, TableRlsState> {
  const tables = new Map<string, TableRlsState>();
  const get = (t: string): TableRlsState => {
    let s = tables.get(t);
    if (!s) {
      s = { enabled: false, forced: false, policies: new Map() };
      tables.set(t, s);
    }
    return s;
  };

  for (const m of stripSqlComments(sql).matchAll(EVENT_RE)) {
    if (m[3] !== undefined) {
      const state = get(pick(m[1], m[2]));
      const action = m[3].replace(/\s+/g, ' ').toUpperCase();
      if (action === 'ENABLE') state.enabled = true;
      else if (action === 'DISABLE') state.enabled = false;
      else if (action === 'FORCE') state.forced = true;
      else state.forced = false;
    } else if (m[4] !== undefined || m[5] !== undefined) {
      const from = pick(m[4], m[5]);
      const to = pick(m[6], m[7]);
      const state = tables.get(from);
      if (state) {
        tables.delete(from);
        tables.set(to, state);
      }
    } else if (m[8] !== undefined || m[9] !== undefined) {
      get(pick(m[10], m[11])).policies.delete(pick(m[8], m[9]));
    } else {
      const name = pick(m[12], m[13]);
      get(pick(m[14], m[15])).policies.set(name, parsePolicyBody(name, m[16] ?? ''));
    }
  }
  return tables;
}

const isTrue = (expr: string | null): boolean => expr !== null && /^\(?\s*true\s*\)?$/i.test(expr);

/** Violações de uma tabela TENANT-BEARING no estado final das migrations. */
export function tenantTableViolations(state: TableRlsState | undefined): string[] {
  if (!state) return ['sem ENABLE ROW LEVEL SECURITY'];
  const out: string[] = [];
  if (!state.enabled) out.push('sem ENABLE ROW LEVEL SECURITY');
  if (!state.forced) out.push('sem FORCE ROW LEVEL SECURITY (o dono da tabela ignoraria a policy)');
  if (state.policies.size === 0) out.push('sem CREATE POLICY');
  for (const p of state.policies.values()) {
    if (isTrue(p.using) || isTrue(p.withCheck)) {
      out.push(`policy "${p.name}" (FOR ${p.command}) é permissiva: USING/WITH CHECK (true) libera qualquer tenant`);
    }
  }
  return out;
}

/**
 * Catálogos globais (sem organizationId/tenantId): leitura global é intencional, mas ESCRITA não
 * pode ser `true` — senão qualquer tenant (papel de app) altera o catálogo de todos (DEM-20261211-006a).
 */
export const GLOBAL_CATALOG_TABLES = [
  'JobRole',
  'AgentDefinition',
  'AgentVersion',
  'RoleAgentGrant',
  'CapabilityDefinition',
  'AgentCapabilityGrant',
  'RoleCapabilityGrant',
  'Plan',
  'Integration',
] as const;

/**
 * Achados ABERTOS conhecidos (policy de escrita `(true)` ainda vigente). Fonte: handoff 13→12
 * `.agents/handoffs/onda-dem-20261211/13-para-12-catalog-write-policy.md`. Quando a migration da Vera 12
 * entrar, o gate passa a exigir que esta lista seja esvaziada (tabela corrigida + listada = falha).
 */
export const KNOWN_OPEN_CATALOG_WRITE_FINDINGS: readonly string[] = [...GLOBAL_CATALOG_TABLES];

export function catalogWriteViolations(state: TableRlsState | undefined): string[] {
  if (!state) return ['sem RLS'];
  const out: string[] = [];
  if (!state.enabled) out.push('sem ENABLE ROW LEVEL SECURITY');
  if (!state.forced) out.push('sem FORCE ROW LEVEL SECURITY');
  for (const p of state.policies.values()) {
    if (p.command === 'SELECT') continue;
    if (p.using === null && p.withCheck === null) continue;
    if (isTrue(p.using) || isTrue(p.withCheck)) {
      out.push(`policy "${p.name}" (FOR ${p.command}) permite escrita por qualquer papel: USING/WITH CHECK (true)`);
    }
  }
  return out;
}
