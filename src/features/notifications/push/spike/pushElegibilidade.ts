/**
 * Política de elegibilidade do Web Push (spike, sintético).
 * Base: decisão multicanal de Marcelo (2026-12-13) — P0/P1 Central+e-mail,
 * P2 só Central, P3 consolidado semanal; Web Push só após homologação.
 * Logo: push é toque adicional só p/ P0/P1, com flag ligada, opt-in do
 * usuário e homologação da plataforma aprovada. P2/P3 nunca viram push.
 * Horário silencioso p/ P1 é PROPOSTA (22h–7h), aguarda confirmação.
 */
export type Severidade = 'P0' | 'P1' | 'P2' | 'P3';

export interface ContextoPush {
  severidade: Severidade;
  flagLigada: boolean;
  optIn: boolean;
  homologacaoAprovada: boolean;
  horaLocal: number; // 0–23, America/Sao_Paulo
  ultimaMesmaChaveMinAtras: number | null; // dedup
}

export type Motivo =
  | 'elegivel' | 'flag-desligada' | 'sem-opt-in' | 'sem-homologacao'
  | 'severidade-sem-push' | 'horario-silencioso' | 'duplicado';

export const JANELA_DEDUP_MIN = 30;

export function avaliarElegibilidade(ctx: ContextoPush): { elegivel: boolean; motivo: Motivo } {
  if (!ctx.flagLigada) return { elegivel: false, motivo: 'flag-desligada' };
  if (!ctx.homologacaoAprovada) return { elegivel: false, motivo: 'sem-homologacao' };
  if (!ctx.optIn) return { elegivel: false, motivo: 'sem-opt-in' };
  if (ctx.severidade === 'P2' || ctx.severidade === 'P3') {
    return { elegivel: false, motivo: 'severidade-sem-push' };
  }
  if (ctx.ultimaMesmaChaveMinAtras !== null && ctx.ultimaMesmaChaveMinAtras < JANELA_DEDUP_MIN) {
    return { elegivel: false, motivo: 'duplicado' };
  }
  const silencioso = ctx.horaLocal >= 22 || ctx.horaLocal < 7;
  if (silencioso && ctx.severidade === 'P1') return { elegivel: false, motivo: 'horario-silencioso' };
  return { elegivel: true, motivo: 'elegivel' };
}
