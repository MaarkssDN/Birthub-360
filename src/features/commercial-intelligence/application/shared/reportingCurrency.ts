/**
 * Contrato monetário único dos relatórios de forecast/metas: somas e tickets só na
 * moeda de reporte (moeda da meta do período, ou BRL sem meta), nunca moeda distinta
 * somada crua sob o rótulo exibido. Contagens/win rate incluem todas as moedas.
 * Quem exclui expõe `reportingCurrency` + `excludedByCurrencyCount` (verdade de estado).
 */

export function reportingCurrencyOf(goalCurrency: string | null | undefined): string {
  return goalCurrency?.trim() ? goalCurrency.trim().toUpperCase() : 'BRL';
}

export function isInReportingCurrency(
  dealCurrency: string | null | undefined,
  reportingCurrency: string,
): boolean {
  return (dealCurrency ?? 'BRL').toUpperCase() === reportingCurrency;
}
