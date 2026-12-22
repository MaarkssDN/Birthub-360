import type { ApiKeyActivationStatus } from './apiKeys.api.js';

/**
 * Rótulos pt-BR dos motivos internos de negação, compartilhados entre o
 * aviso do painel e o resumo copiável para não divergirem.
 */
export const DENIAL_REASON_LABELS: Record<string, string> = {
  revoked: 'chave revogada',
  expired: 'chave expirada',
  organization_not_enabled: 'organização não habilitada',
  insufficient_scope: 'escopo insuficiente',
  invalid: 'chave inválida',
  other: 'outro motivo',
};

/**
 * Entrada tolerante a payload antigo: qualquer resumo pode estar ausente e
 * vira zero/não informado no texto, sem inventar valor. O painel passa o
 * status completo; os testes exercitam as ausências.
 */
export type ApiKeySummaryTextInput = Partial<ApiKeyActivationStatus>;

function count(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function windowDays(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function onOff(enabled: boolean | undefined): string {
  return enabled ? 'ligada' : 'desligada';
}

/** ISO válido como veio do servidor; ausente/inválido não inventa data. */
function isoOrNull(value: string | null | undefined): string | null {
  if (!value || Number.isNaN(new Date(value).getTime())) return null;
  return value;
}

function breakdown(entries: [string, number][], label: (key: string) => string): string {
  const parts = entries
    .filter(([, value]) => count(value) > 0)
    .map(([key, value]) => `${count(value)} ${label(key)}`);
  return parts.length > 0 ? ` (${parts.join(', ')})` : '';
}

/**
 * Resumo em texto puro dos summaries exibidos no painel ADMIN, para colar em
 * chamado/ata. Só contagens, travas, escopos do catálogo e datas ISO da
 * fotografia: nunca nome, id, segredo, hash ou qualquer PII — a entrada nem
 * carrega esses campos. Zeros aparecem (resumo completo, não só alertas).
 */
/** Nome do arquivo .txt do resumo: `resumo-chaves-api-AAAA-MM-DD.txt`. */
export function summaryTextFilename(now: Date): string {
  return `resumo-chaves-api-${now.toISOString().slice(0, 10)}.txt`;
}

export function buildApiKeySummaryText(status: ApiKeySummaryTextInput): string {
  const grantable = status.scopes?.grantable ?? [];
  const reserved = status.scopes?.reserved ?? [];
  const scopeSummary = status.scopeSummary;
  const usableByScope = breakdown(
    grantable.map((scope) => [scope, scopeSummary?.byScope?.[scope] ?? 0] as const),
    (scope) => scope,
  );
  const generatedAt = isoOrNull(status.generatedAt);
  const oldestUsable = isoOrNull(scopeSummary?.oldestUsableCreatedAt);
  const expiration = status.expirationSummary;
  const usage = status.usageSummary;
  const denied = status.deniedSummary;
  const writes = status.writeSummary;
  const lifecycle = status.lifecycleSummary;

  return [
    'Resumo das chaves de API',
    `Gerado em: ${generatedAt ?? 'não informado'}`,
    `Kill switch global: ${onOff(status.globalKillSwitchEnabled)}`,
    `Flag da organização: ${onOff(status.organizationFlagEnabled)}`,
    `Acesso efetivo: ${onOff(status.effectiveEnabled)}`,
    `Escopos concedíveis: ${grantable.length > 0 ? grantable.join(', ') : 'nenhum'}`,
    `Escopos reservados: ${reserved.length > 0 ? reserved.join(', ') : 'nenhum'}`,
    `Chaves utilizáveis: ${count(scopeSummary?.usableKeys)} de ${count(status.legacySummary?.total)}${usableByScope}`,
    `Chave utilizável mais antiga criada em: ${oldestUsable ?? 'nenhuma'}`,
    `Legadas inertes: ${count(status.legacySummary?.legacyInert)} de ${count(status.legacySummary?.total)}`,
    `Revogadas: ${count(status.legacySummary?.revoked)} de ${count(status.legacySummary?.total)}`,
    `Expirando em ${windowDays(expiration?.windowDays, 30)} dias: ${count(expiration?.expiringSoon)}; expiradas: ${count(expiration?.expired)}`,
    `Sem uso recente (${windowDays(usage?.windowDays, 90)} dias): nunca usadas ${count(usage?.neverUsed)}; sem uso ${count(usage?.stale)}`,
    `Negações (${windowDays(denied?.windowDays, 7)} dias): ${count(denied?.total)}${breakdown(
      Object.entries(denied?.byReason ?? {}),
      (reason) => `por ${DENIAL_REASON_LABELS[reason] ?? reason}`,
    )}`,
    `Escritas (${windowDays(writes?.windowDays, 7)} dias): ${count(writes?.total)}${breakdown(
      Object.entries(writes?.byScope ?? {}),
      (scope) => (scope === 'other' ? 'outro escopo' : scope),
    )}`,
    `Ciclo (${windowDays(lifecycle?.windowDays, 7)} dias): criadas ${count(lifecycle?.created)}; revogadas ${count(lifecycle?.revoked)}`,
  ].join('\n');
}
