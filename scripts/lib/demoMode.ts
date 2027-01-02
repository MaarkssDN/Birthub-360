// Modo demo isolado e identificado (N74, Agente 14 — Bia; §25, bloqueador B-06).
//
// O C11 (PR #1521) garante que o dado fictício nasce identificado nos seeds.
// Este módulo é a política de runtime do modo demo: como classificar um
// tenant, o que pode sair dele para o mundo real, como ele se identifica na
// tela/exportação e como termina (expiração, expurgo, conversão) sem que
// dado fictício vire dado real nem o contrário.
//
// Regras centrais, todas fail-closed:
// - Tenant sem prova de ser demo NÃO é demo: classificação 'desconhecido'
//   bloqueia efeito externo e escrita demo até um humano resolver.
// - Em demo, efeito externo (e-mail, WhatsApp, webhook, cobrança, sync com
//   CRM externo, push) é sempre simulado — nunca enviado de verdade.
// - Conversão demo → real nunca é "tirar o marcador": ou nasce tenant real
//   novo, ou expurga o fictício antes. Remover a identificação de dado
//   fictício é exatamente a mistura que o B-06 proíbe.
//
// Módulo puro, sem dependência de banco/UI: quem chama (backend, shell,
// workers) aplica a decisão. A fiação na tela é handoff (31 Noa/33 Célia);
// a flag persistida no schema é handoff (11 Pietro/12 Vera).

/**
 * Marcador visível do dado fictício. Mesmo literal de
 * `scripts/lib/demoMarker.ts` (C11, PR #1521): quando aquele PR mergear,
 * trocar esta constante por import de lá — uma fonte só.
 */
export const DEMO_SYNTHETIC_MARKER = '[DEMO-SYNTHETIC]';

export type TenantClassification = 'demo' | 'real' | 'desconhecido';

export interface TenantIdentityInput {
  /** Nome exibido da organização (campo que a tela mostra). */
  organizationName?: string | null;
  /** Flag explícita persistida, quando o schema a tiver (handoff 11/12). */
  isDemoFlag?: boolean | null;
}

function hasDemoMarker(name: string | null | undefined): boolean {
  return typeof name === 'string' && name.trimStart().startsWith(DEMO_SYNTHETIC_MARKER);
}

/**
 * Classifica o tenant sem chute:
 * - flag explícita e marcador concordando (ou só um deles presente) decide;
 * - flag `false` com marcador no nome é conflito → 'desconhecido'
 *   (alguém renomeou ou a flag está errada; humano resolve, nada vaza);
 * - sem flag e sem marcador → 'desconhecido', nunca 'real' por omissão.
 */
export function classifyTenant(input: TenantIdentityInput): TenantClassification {
  const marked = hasDemoMarker(input.organizationName);
  if (input.isDemoFlag === true) return 'demo';
  if (input.isDemoFlag === false) return marked ? 'desconhecido' : 'real';
  return marked ? 'demo' : 'desconhecido';
}

export function isDemoTenant(input: TenantIdentityInput): boolean {
  return classifyTenant(input) === 'demo';
}

/** Seed/reset/expurgo demo só roda em tenant comprovadamente demo. */
export function assertDemoTenant(input: TenantIdentityInput, operation: string): void {
  const classification = classifyTenant(input);
  if (classification !== 'demo') {
    throw new Error(
      `N74/B-06: operação demo "${operation}" recusada — tenant classificado como ` +
        `"${classification}", não "demo". Dado fictício não entra em tenant sem prova de isolamento.`,
    );
  }
}

/** Dado real (importação, sync de entrada) só entra em tenant real comprovado. */
export function assertRealDataAllowed(input: TenantIdentityInput, operation: string): void {
  const classification = classifyTenant(input);
  if (classification !== 'real') {
    throw new Error(
      `N74/B-06: operação com dado real "${operation}" recusada — tenant classificado como ` +
        `"${classification}", não "real". Dado real não entra em demo nem em tenant não resolvido.`,
    );
  }
}

export type DemoSideEffect =
  | 'email'
  | 'whatsapp'
  | 'webhook-saida'
  | 'cobranca'
  | 'sync-crm-externo'
  | 'push'
  | 'interno';

export type SideEffectDecision = 'permitido' | 'simulado' | 'bloqueado';

/**
 * O que pode sair do tenant:
 * - real: tudo permitido (as guardas normais de cada canal continuam valendo);
 * - demo: interno permitido, externo apenas simulado (registra, não envia);
 * - desconhecido: interno permitido, externo bloqueado até classificar.
 */
export function sideEffectPolicy(
  classification: TenantClassification,
  effect: DemoSideEffect,
): SideEffectDecision {
  if (effect === 'interno' || classification === 'real') return 'permitido';
  return classification === 'demo' ? 'simulado' : 'bloqueado';
}

export function assertSideEffectAllowed(
  input: TenantIdentityInput,
  effect: DemoSideEffect,
): SideEffectDecision {
  const decision = sideEffectPolicy(classifyTenant(input), effect);
  if (decision === 'bloqueado') {
    throw new Error(
      `N74/B-06: efeito externo "${effect}" bloqueado — tenant não classificado. ` +
        'Classifique o tenant (demo ou real) antes de enviar qualquer coisa para fora.',
    );
  }
  return decision;
}

export interface DemoBanner {
  classification: Exclude<TenantClassification, 'real'>;
  title: string;
  message: string;
}

/**
 * Identificação visível para o shell renderizar (handoff 31 Noa/33 Célia).
 * Tenant real não ganha banner; demo e desconhecido ganham — silêncio
 * sobre a natureza do dado é o defeito que o §25 proíbe.
 */
export function demoBanner(input: TenantIdentityInput): DemoBanner | null {
  const classification = classifyTenant(input);
  if (classification === 'real') return null;
  if (classification === 'demo') {
    return {
      classification,
      title: 'Ambiente de demonstração',
      message:
        'Você está vendo dados fictícios de demonstração. Nada aqui é operação real ' +
        'e nenhum envio externo (e-mail, WhatsApp, cobrança) sai de verdade.',
    };
  }
  return {
    classification,
    title: 'Ambiente não classificado',
    message:
      'Este ambiente ainda não foi classificado como demonstração ou operação real. ' +
      'Envios externos estão bloqueados até a classificação ser resolvida.',
  };
}

/** Marca d'água para relatório/exportação gerados a partir do tenant. */
export function exportWatermark(input: TenantIdentityInput): string | null {
  const classification = classifyTenant(input);
  if (classification === 'real') return null;
  return classification === 'demo'
    ? 'DADOS FICTÍCIOS — DEMONSTRAÇÃO'
    : 'AMBIENTE NÃO CLASSIFICADO — NÃO USAR COMO OPERAÇÃO REAL';
}

/** Prazo padrão de vida de um tenant demo antes do expurgo. */
export const DEMO_TTL_DAYS_DEFAULT = 14;

export function demoExpiresAt(createdAt: Date, ttlDays: number = DEMO_TTL_DAYS_DEFAULT): Date {
  if (!Number.isFinite(ttlDays) || ttlDays <= 0) {
    throw new Error('N74/B-06: TTL de demo deve ser positivo.');
  }
  return new Date(createdAt.getTime() + ttlDays * 24 * 60 * 60 * 1000);
}

export function isDemoExpired(
  createdAt: Date,
  now: Date,
  ttlDays: number = DEMO_TTL_DAYS_DEFAULT,
): boolean {
  return now.getTime() >= demoExpiresAt(createdAt, ttlDays).getTime();
}

/**
 * Expurgo automático só alcança tenant comprovadamente demo e vencido.
 * Tenant real ou desconhecido nunca é expurgado por esta política —
 * apagar dado real por engano é pior que manter demo vencido.
 */
export function purgeEligible(
  input: TenantIdentityInput,
  createdAt: Date,
  now: Date,
  ttlDays: number = DEMO_TTL_DAYS_DEFAULT,
): boolean {
  return classifyTenant(input) === 'demo' && isDemoExpired(createdAt, now, ttlDays);
}

export type DemoConversionStep =
  | 'criar-tenant-real-novo'
  | 'expurgar-dados-ficticios'
  | 'remover-marcador-apos-expurgo'
  | 'reclassificar-como-real';

/**
 * Plano de conversão demo → real. A ordem é a garantia: o marcador só sai
 * depois que o fictício saiu. Quem executa (onboarding/billing) segue os
 * passos; pular o expurgo transforma demonstração em "histórico real".
 */
export function demoConversionPlan(strategy: 'tenant-novo' | 'mesmo-tenant'): DemoConversionStep[] {
  if (strategy === 'tenant-novo') {
    return ['criar-tenant-real-novo', 'expurgar-dados-ficticios'];
  }
  return ['expurgar-dados-ficticios', 'remover-marcador-apos-expurgo', 'reclassificar-como-real'];
}
