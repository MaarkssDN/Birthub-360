import { toDeterministicCnpj } from '../../cnpj.js';

/**
 * N55 — decisão pura do enriquecimento automático de CNPJ.
 *
 * O enriquecimento canônico (`enrichCompany` + `cnpjLookup`/BrasilAPI) já
 * preenche os dados da empresa a partir do CNPJ, mas só era disparado na
 * criação da empresa ou por ação manual. Adicionar/corrigir o CNPJ de uma
 * empresa existente não preenchia nada — o operador tinha que lembrar de
 * clicar em "enriquecer". Esta decisão fecha esse buraco sem duplicar o
 * pipeline: ela só diz SE o update deve disparar o enriquecimento existente.
 *
 * Compara identidades determinísticas (14 dígitos com dígito verificador
 * válido, via `toDeterministicCnpj`), nunca a string crua: o mesmo CNPJ
 * digitado com e sem pontuação é o mesmo CNPJ e não redispara provider.
 * CNPJ inválido/ausente nunca consome cota de fonte externa.
 */
export type CnpjAutoEnrichmentDecision =
  | {
      shouldEnrich: true;
      /** CNPJ normalizado (14 dígitos) que deve ir para o enriquecimento. */
      cnpj: string;
      reason: 'cnpj-adicionado' | 'cnpj-alterado';
      /**
       * Sempre `true`: se a empresa já foi enriquecida, o cache fresco
       * (`isEnrichmentFresh`) descreve a identidade cadastral anterior (ou
       * nenhuma) — sem force, o enriquecimento automático seria pulado e os
       * dados do CNPJ novo nunca seriam preenchidos.
       */
      force: true;
    }
  | {
      shouldEnrich: false;
      reason: 'cnpj-inalterado' | 'cnpj-removido' | 'cnpj-ausente-ou-invalido';
    };

export function decideCnpjAutoEnrichment(
  previousCnpj: string | null | undefined,
  nextCnpj: string | null | undefined,
): CnpjAutoEnrichmentDecision {
  const previous = toDeterministicCnpj(previousCnpj);
  const next = toDeterministicCnpj(nextCnpj);

  if (!next) {
    // Remover o CNPJ não tem o que preencher; nunca foi válido também não.
    return {
      shouldEnrich: false,
      reason: previous ? 'cnpj-removido' : 'cnpj-ausente-ou-invalido',
    };
  }
  if (previous === next) {
    return { shouldEnrich: false, reason: 'cnpj-inalterado' };
  }
  return {
    shouldEnrich: true,
    cnpj: next,
    reason: previous ? 'cnpj-alterado' : 'cnpj-adicionado',
    force: true,
  };
}
