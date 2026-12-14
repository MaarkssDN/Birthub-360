import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Loader2 } from 'lucide-react';
import type React from 'react';
import { useEffect, useId, useState } from 'react';

export interface PaginationProps {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  /** Total de itens, mostrado ao lado do número de páginas (ex.: "10.450 contatos"). */
  totalItems?: number;
  /** Rótulo no plural pro totalItems (ex.: "contatos", "empresas"). */
  itemLabel?: string;
  /** Tamanho da página atual. */
  pageSize?: number;
  /** Callback para alterar o tamanho da página. */
  onPageSizeChange?: (size: number) => void;
  /** Opções de tamanho de página disponíveis (default: [20, 50, 100]). */
  pageSizeOptions?: number[];
  /** Indica se os dados estão sendo carregados assincronamente. */
  loading?: boolean;
  /** Nome do landmark quando há mais de uma paginação na tela (ex.: "Paginação de contatos"). */
  ariaLabel?: string;
}

/**
 * Paginação assíncrona com suporte a grandes volumes de dados (10.000+ registros).
 * Suporta seletor de limite por página, navegação rápida (primeira/última página)
 * e salto direto de página.
 */
export function Pagination({
  page,
  totalPages,
  onPageChange,
  totalItems,
  itemLabel,
  pageSize,
  onPageSizeChange,
  pageSizeOptions = [20, 50, 100],
  loading = false,
  ariaLabel = 'Paginação',
}: PaginationProps) {
  const [jumpPage, setJumpPage] = useState(String(page));
  const [jumpError, setJumpError] = useState<string | null>(null);
  // IDs únicos por instância — duas paginações na mesma página não podem colidir
  // no htmlFor/id (axe duplicate-id / label association).
  const instanceId = useId();
  const pageSizeId = `${instanceId}-page-size`;
  const pageSizeHintId = `${instanceId}-page-size-hint`;
  const jumpInputId = `${instanceId}-jump`;
  const jumpHintId = `${instanceId}-jump-hint`;
  const jumpErrorId = `${instanceId}-jump-erro`;

  useEffect(() => {
    setJumpPage(String(page));
    setJumpError(null);
  }, [page]);

  if (totalPages <= 1) return null;

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(jumpPage, 10);
    // Erro identificado com sugestão de correção (WCAG 3.3.1/3.3.3): antes
    // o valor era clampado/resetado em silêncio e a pessoa não sabia que
    // a página pedida não existia. Mantém o digitado p/ corrigir.
    if (Number.isNaN(parsed) || parsed < 1 || parsed > totalPages) {
      setJumpError(`Página inválida. Informe um número entre 1 e ${totalPages}.`);
      return;
    }
    setJumpError(null);
    if (parsed !== page) {
      onPageChange(parsed);
    }
    setJumpPage(String(parsed));
  };

  const formattedTotal = typeof totalItems === 'number' ? totalItems.toLocaleString('pt-BR') : null;

  return (
    // <nav> nomeado: landmark de navegação para teclado/leitor de tela (WCAG 1.3.1/4.1.2).
    <nav
      aria-label={ariaLabel}
      aria-busy={loading || undefined}
      className="p-4 border-t border-line bg-surface-2/50 flex flex-wrap items-center justify-between gap-4"
    >
      {/* Informações da página e total */}
      <div className="flex items-center gap-3">
        {loading && (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-brand shrink-0" aria-hidden="true" />
        )}
        {/* Região viva sempre montada: anuncia "Carregando…" uma vez ao
            ligar, sem nascer junto com o conteúdo. */}
        <span className="sr-only" role="status">
          {loading ? 'Carregando…' : ''}
        </span>
        <span className="text-xs text-ink-2 font-semibold">
          Página {page} de {Math.max(1, totalPages)}
          {typeof totalItems === 'number' && itemLabel ? ` · ${formattedTotal} ${itemLabel}` : ''}
        </span>

        {/* Seletor de registros por página */}
        {onPageSizeChange && pageSize && (
          <div className="flex items-center gap-1.5 ml-2 pl-3 border-l border-line text-xs text-ink-2">
            <label htmlFor={pageSizeId} className="font-medium text-[11px]">
              Exibir:
            </label>
            <select
              id={pageSizeId}
              value={pageSize}
              disabled={loading}
              aria-describedby={pageSizeHintId}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="bg-surface border border-input rounded-lg px-2 py-1 text-xs font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface cursor-pointer"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt} / pág
                </option>
              ))}
            </select>
            {/* Trocar o tamanho recarrega a lista na hora: avisar antes do
                uso é a exceção do WCAG 3.2.2 p/ mudança em input. */}
            <span id={pageSizeHintId} className="sr-only">
              A lista atualiza ao escolher.
            </span>
          </div>
        )}
      </div>

      {/* Controles de navegação */}
      <div className="flex items-center gap-2">
        {/* Formulário de pulo direto de página para grandes volumes.
            Sem submit no blur: sair do campo não muda a página sem aviso
            (WCAG 3.2.2) — o salto é só no Enter/envio explícito. */}
        {totalPages > 3 && (
          <form
            onSubmit={handleJumpSubmit}
            className="flex flex-wrap items-center gap-1.5 mr-2 text-xs text-ink-2"
          >
            <label htmlFor={jumpInputId} className="sr-only">
              Ir para a página
            </label>
            <span className="text-[11px] font-medium hidden sm:inline">Ir para:</span>
            <input
              id={jumpInputId}
              type="number"
              inputMode="numeric"
              autoComplete="off"
              aria-describedby={jumpError ? `${jumpHintId} ${jumpErrorId}` : jumpHintId}
              aria-invalid={jumpError ? true : undefined}
              min={1}
              max={totalPages}
              value={jumpPage}
              disabled={loading}
              onChange={(e) => {
                setJumpPage(e.target.value);
                setJumpError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleJumpSubmit(e);
                }
              }}
              className={`w-14 bg-surface border rounded-lg px-2 py-1 text-xs font-semibold text-ink text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-surface [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                jumpError
                  ? 'border-danger focus-visible:ring-danger'
                  : 'border-input focus-visible:ring-focus-ring'
              }`}
            />
            <span id={jumpHintId} className="sr-only">
              Página entre 1 e {totalPages}. Pressione Enter para ir.
            </span>
            {jumpError && (
              <span
                id={jumpErrorId}
                role="alert"
                className="w-full text-[11px] font-medium text-danger"
              >
                {jumpError}
              </span>
            )}
            <button type="submit" className="sr-only">
              Pular
            </button>
          </form>
        )}

        {/* Botão Primeira Página */}
        {totalPages > 2 && (
          <button
            type="button"
            disabled={page === 1 || loading}
            onClick={() => onPageChange(1)}
            title="Primeira página"
            aria-label="Primeira página"
            className="p-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm active:scale-95 disabled:hover:scale-100 hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            <ChevronsLeft className="w-4 h-4" aria-hidden="true" />
          </button>
        )}

        {/* Botão Anterior — o rótulo fica `sr-only` abaixo de sm (visual só-ícone) mas
            permanece na árvore de acessibilidade, então o nome acessível é sempre
            "Anterior" (WCAG 2.4.6 label-in-name / axe button-name). */}
        <button
          type="button"
          disabled={page === 1 || loading}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm active:scale-95 disabled:hover:scale-100 hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />{' '}
          <span className="sr-only sm:not-sr-only">Anterior</span>
        </button>

        {/* Botão Próxima — mesmo padrão do botão Anterior. */}
        <button
          type="button"
          disabled={page === totalPages || totalPages === 0 || loading}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm active:scale-95 disabled:hover:scale-100 hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
        >
          <span className="sr-only sm:not-sr-only">Próxima</span>{' '}
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </button>

        {/* Botão Última Página */}
        {totalPages > 2 && (
          <button
            type="button"
            disabled={page === totalPages || totalPages === 0 || loading}
            onClick={() => onPageChange(totalPages)}
            title="Última página"
            aria-label="Última página"
            className="p-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm active:scale-95 disabled:hover:scale-100 hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            <ChevronsRight className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </nav>
  );
}
