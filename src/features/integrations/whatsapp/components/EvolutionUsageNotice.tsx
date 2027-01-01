/**
 * Aviso de uso da Evolution API — requisito do lote (Blueprint 45 Onda 1, Agente 56).
 *
 * O LICENSE da Evolution API 2.3.8 (Apache-2.0 com condições adicionais, blob
 * 0764bd0b134085de6dda199dc32d8dd49c748b8e) exige aviso claro de uso visível a
 * administradores, acessível na documentação ou página de configurações — inclusive em
 * sistema fechado. Este componente é esse aviso no painel WhatsApp de Integrações.
 * Não remover sem decisão registrada: sem ele, o uso pode exigir licença comercial.
 */
export function EvolutionUsageNotice() {
  return (
    <p className="text-xs text-ink-2" data-testid="evolution-usage-notice">
      Transporte WhatsApp: Evolution API (Evolution Foundation), versão 2.3.8.
    </p>
  );
}
