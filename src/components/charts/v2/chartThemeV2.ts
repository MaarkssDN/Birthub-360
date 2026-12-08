/**
 * chartThemeV2 — Agente 38 (Nara), Onda ONDA-DESIGN-PREMIUM-2026-11-24.
 * Reconciliado na identidade unificada (Etapa 03, 2026-11-28): a paleta
 * "navy" original foi substituída pelos tokens oficiais Neon (L1) via
 * espelho TS canônico — zero hex literal neste arquivo.
 *
 * Cores fixas (não reagem a tema) porque o chrome de gráfico v2 é
 * calibrado para a superfície escura — mesma filosofia do
 * chartPalette.ts v1 (validação ΔE em CVD/visão normal).
 */

import {
  BIRTHHUB_COLORS_DARK as C,
  BIRTHHUB_SEMANTICS_DARK as S,
} from '../../../../identidade-visual/birthhub360/tokens/birthhub360';

/** Acento primário — ciano interativo da marca Neon. */
export const CHART_V2_PRIMARY = S.interactivePrimary;

/** Série secundária — íris, par complementar do ciano. */
export const CHART_V2_SECONDARY = C.iris;

/** Série terciária — verde sucesso para métricas positivas. */
export const CHART_V2_POSITIVE = C.success;

/** Série de atenção — dourado oficial. */
export const CHART_V2_WARNING = C.warning;

/** Série crítica — vermelho oficial. */
export const CHART_V2_CRITICAL = C.danger;

/** Tema categórico (slots 1–5) para múltiplas séries. */
export const SERIES_V2 = [
  CHART_V2_PRIMARY,
  CHART_V2_SECONDARY,
  CHART_V2_POSITIVE,
  CHART_V2_WARNING,
  CHART_V2_CRITICAL,
] as const;

/** Tinta e chrome recessivos sobre a superfície elevada Neon. */
export const INK_V2 = {
  /** Labels de eixo/tooltip — texto secundário Neon (~7:1 sobre surface). */
  muted: S.textSecondary,
  /** Grid lines — borda sutil oficial (ciano a 18%). */
  grid: S.borderSubtle,
  /** Eixo — borda padrão oficial (ciano a 22%). */
  axis: S.border,
  /** Tooltip surface — superfície elevada. */
  tooltipBg: S.surfaceElevated,
  tooltipBorder: S.borderSubtle,
} as const;

/** Estilo do tooltip Recharts v2. */
export const tooltipStyleV2 = {
  backgroundColor: INK_V2.tooltipBg,
  border: `1px solid ${INK_V2.tooltipBorder}`,
  borderRadius: 12,
  fontSize: 12,
  color: S.textPrimary,
} as const;

/** Cor de linha de referência/meta (ex.: target line) — derivação documentada:
    texto secundário Neon a 50% de opacidade. */
export const REFERENCE_V2 = 'rgba(158, 173, 200, 0.5)';
