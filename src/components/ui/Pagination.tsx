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
}: PaginationProps) {
  const [jumpPage, setJumpPage] = useState(String(page));
  // IDs únicos por instância — duas paginações na mesma página não podem colidir
  // no htmlFor/id (axe duplicate-id / label association).
  const instanceId = useId();
  const pageSizeId = `${instanceId}-page-size`;
  const jumpInputId = `${instanceId}-jump`;

  useEffect(() => {
    setJumpPage(String(page));
  }, [page]);

  if (totalPages <= 1) return null;

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(jumpPage, 10);
    if (!Number.isNaN(parsed)) {
      const clamped = Math.max(1, Math.min(totalPages, parsed));
      if (clamped !== page) {
        onPageChange(clamped);
      }
      setJumpPage(String(clamped));
    } else {
      setJumpPage(String(page));
    }
  };

  const formattedTotal = typeof totalItems === 'number' ? totalItems.toLocaleString('pt-BR') : null;

  // Motivo do disabled comunicado no aria-label/title (id3783): opacity-40 sozinha
  // não diz se é fronteira de página ou carregamento.
  const firstDisabledReason = loading
    ? 'carregando dados'
    : page === 1
      ? 'já está na primeira página'
      : null;
  const lastDisabledReason = loading
    ? 'carregando dados'
    : page === totalPages || totalPages === 0
      ? 'já está na última página'
      : null;

  return (
    // <nav> nomeado: landmark de navegação para teclado/leitor de tela (WCAG 1.3.1/4.1.2).
    <nav
      aria-label="Paginação"
      aria-busy={loading || undefined}
      className="p-4 border-t border-line bg-surface-2/50 flex flex-wrap items-center justify-between gap-4"
    >
      {/* Informações da página e total */}
      <div className="flex items-center gap-3">
        {loading && (
          <Loader2
            className="w-3.5 h-3.5 motion-safe:animate-spin text-brand shrink-0"
            aria-hidden="true"
          />
        )}
        {/* Live region: mudança de página é anunciada sem mover o foco. */}
        <span role="status" className="text-xs text-ink-2 font-semibold">
          Página {page} de {Math.max(1, totalPages)}
          {typeof totalItems === 'number' && itemLabel ? ` · ${formattedTotal} ${itemLabel}` : ''}
        </span>

        {/* Seletor de registros por página */}
        {onPageSizeChange && pageSize && (
          <div className="flex items-center gap-1.5 ml-2 pl-3 border-l border-line text-xs text-ink-2">
            <label htmlFor={pageSizeId} className="font-medium text-xs">
              Exibir:
            </label>
            <select
              id={pageSizeId}
              value={pageSize}
              disabled={loading}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="bg-surface border border-line rounded-lg px-2 py-1 text-xs font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand cursor-pointer"
              className="bg-surface border border-line rounded-lg px-2 py-1 text-xs pointer-coarse:min-h-11 pointer-coarse:text-base font-semibold text-ink focus:outline-none focus:ring-1 focus:ring-brand cursor-pointer"
              className="bg-surface border border-line rounded-lg px-2 py-1 text-xs font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface cursor-pointer"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt} / pág
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Controles de navegação */}
      <div className="flex items-center gap-2">
        {/* Formulário de pulo direto de página para grandes volumes */}
        {totalPages > 3 && (
          <form
            onSubmit={handleJumpSubmit}
            className="flex items-center gap-1.5 mr-2 text-xs text-ink-2"
          >
            <label htmlFor={jumpInputId} className="sr-only">
              Ir para a página
            </label>
            <span className="text-xs font-medium hidden sm:inline">Ir para:</span>
            <input
              id={jumpInputId}
              type="number"
              min={1}
              max={totalPages}
              value={jumpPage}
              disabled={loading}
              onChange={(e) => setJumpPage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleJumpSubmit(e);
                }
              }}
              className="min-h-11 w-14 bg-surface border border-line rounded-lg px-2 py-1 text-xs font-semibold text-ink text-center focus:outline-none focus:ring-1 focus:ring-brand [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              onBlur={handleJumpSubmit}
              className="w-14 bg-surface border border-line rounded-lg px-2 py-1 text-xs font-semibold text-ink text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              className="w-14 pointer-coarse:w-16 bg-surface border border-line rounded-lg px-2 py-1 text-xs pointer-coarse:min-h-11 pointer-coarse:text-base font-semibold text-ink text-center focus:outline-none focus:ring-1 focus:ring-brand [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              className="w-14 bg-surface border border-line rounded-lg px-2 py-1 text-xs font-semibold text-ink text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <button type="submit" className="sr-only focus:not-sr-only focus:min-h-11 focus:px-3 focus:rounded-lg focus:bg-surface focus:border focus:border-line focus:font-semibold focus:outline-none focus:ring-2 focus:ring-brand">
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
            title={
              firstDisabledReason ? `Indisponível: ${firstDisabledReason}` : 'Primeira página'
            }
            aria-label={
              firstDisabledReason
                ? `Primeira página indisponível: ${firstDisabledReason}`
                : 'Primeira página'
            }
            className="p-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm active:scale-95 disabled:hover:scale-100 hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer text-xs font-semibold"
            title="Primeira página"
            aria-label="Primeira página"
            className="p-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm motion-safe:active:scale-95 disabled:motion-safe:hover:scale-100 motion-safe:hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 cursor-pointer text-xs font-semibold"
            className="grid min-h-11 min-w-11 place-items-center p-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm active:scale-95 disabled:hover:scale-100 hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer text-xs font-semibold"
            className="min-h-11 min-w-11 inline-flex items-center justify-center p-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm active:scale-95 disabled:hover:scale-100 hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer text-xs font-semibold"
            className="p-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm motion-safe:active:scale-95 motion-safe:hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed motion-safe:transition-all motion-safe:duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface text-xs font-semibold"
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
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm motion-safe:active:scale-95 disabled:motion-safe:hover:scale-100 motion-safe:hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 cursor-pointer text-xs font-semibold"
          className="flex min-h-11 items-center gap-1.5 px-3 py-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm active:scale-95 disabled:hover:scale-100 hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer text-xs font-semibold"
          title={firstDisabledReason ? `Indisponível: ${firstDisabledReason}` : undefined}
          aria-label={
            firstDisabledReason ? `Anterior indisponível: ${firstDisabledReason}` : undefined
          }
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm active:scale-95 disabled:hover:scale-100 hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer text-xs font-semibold"
          className="min-h-11 min-w-11 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm active:scale-95 disabled:hover:scale-100 hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer text-xs font-semibold"
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm motion-safe:active:scale-95 motion-safe:hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed motion-safe:transition-all motion-safe:duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface text-xs font-semibold"
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />{' '}
          <span className="sr-only sm:not-sr-only">Anterior</span>
        </button>

        {/* Botão Próxima — mesmo padrão do botão Anterior. */}
        <button
          type="button"
          disabled={page === totalPages || totalPages === 0 || loading}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm motion-safe:active:scale-95 disabled:motion-safe:hover:scale-100 motion-safe:hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 cursor-pointer text-xs font-semibold"
          className="flex min-h-11 items-center gap-1.5 px-3 py-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm active:scale-95 disabled:hover:scale-100 hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer text-xs font-semibold"
          title={lastDisabledReason ? `Indisponível: ${lastDisabledReason}` : undefined}
          aria-label={
            lastDisabledReason ? `Próxima indisponível: ${lastDisabledReason}` : undefined
          }
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm active:scale-95 disabled:hover:scale-100 hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer text-xs font-semibold"
          className="min-h-11 min-w-11 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm active:scale-95 disabled:hover:scale-100 hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer text-xs font-semibold"
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm motion-safe:active:scale-95 motion-safe:hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed motion-safe:transition-all motion-safe:duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface text-xs font-semibold"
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
            title={lastDisabledReason ? `Indisponível: ${lastDisabledReason}` : 'Última página'}
            aria-label={
              lastDisabledReason
                ? `Última página indisponível: ${lastDisabledReason}`
                : 'Última página'
            }
            className="p-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm active:scale-95 disabled:hover:scale-100 hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer text-xs font-semibold"
            title="Última página"
            aria-label="Última página"
            className="p-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm motion-safe:active:scale-95 disabled:motion-safe:hover:scale-100 motion-safe:hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 cursor-pointer text-xs font-semibold"
            className="grid min-h-11 min-w-11 place-items-center p-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm active:scale-95 disabled:hover:scale-100 hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer text-xs font-semibold"
            className="min-h-11 min-w-11 inline-flex items-center justify-center p-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm active:scale-95 disabled:hover:scale-100 hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer text-xs font-semibold"
            className="p-2 rounded-xl bg-surface/70 backdrop-blur-md border border-line text-ink-2 hover:bg-surface-elevated hover:shadow-sm motion-safe:active:scale-95 motion-safe:hover:scale-[1.02] disabled:opacity-40 disabled:cursor-not-allowed motion-safe:transition-all motion-safe:duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface text-xs font-semibold"
          >
            <ChevronsRight className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </nav>
  );
}
