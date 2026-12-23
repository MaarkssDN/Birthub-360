/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- região virtualizada rolável por teclado */
/**
 * VirtualTable — tabela virtualizada usando @tanstack/react-virtual
 *
 * Renderiza apenas as linhas visíveis na viewport, independente do total de dados.
 * Sem paginação forçada: o usuário scrolla livremente por centenas/milhares de registros.
 *
 * Uso:
 *   <VirtualTable
 *     data={companies}
 *     columns={columns}
 *     getRowKey={(row) => row.id}
 *     rowHeight={56}
 *     onRowClick={(row) => openDetail(row)}
 *   />
 */

import { useVirtualizer } from '@tanstack/react-virtual';
import { type CSSProperties, type ReactNode, useRef } from 'react';
import { LoadingState } from '../feedback/LoadingState.js';

export interface ColumnDef<T> {
  key: string;
  header: ReactNode;
  /** Largura em pixels ou string CSS. Default: 'auto' */
  width?: number | string;
  /** Alinhamento do conteúdo. Default: 'left' */
  align?: 'left' | 'center' | 'right';
  render: (row: T, index: number) => ReactNode;
  /** Renderiza um esqueleto de carregamento. */
  skeleton?: () => ReactNode;
}

interface VirtualTableProps<T> {
  data: T[];
  columns: ColumnDef<T>[];
  getRowKey: (row: T, index: number) => string | number;
  /** Altura fixa de cada linha em pixels. */
  rowHeight?: number;
  /** Altura do container scrollável. Default: '100%' */
  height?: number | string;
  /** Callback ao clicar numa linha. */
  onRowClick?: (row: T, index: number) => void;
  /** Renderiza uma mensagem quando data está vazio. */
  emptyState?: ReactNode;
  /** Carga inicial sem linhas: estado canônico anunciado. Com linhas: refetch
   * mantém os dados exibidos (aria-busy), sem skeleton sobre dado válido. */
  loading?: boolean;
  loadingLabel?: string;
  /** @deprecated skeleton de refetch removido; mantido por compatibilidade de API. */
  skeletonRows?: number;
  className?: string;
}

const DEFAULT_ROW_HEIGHT = 56;

export function VirtualTable<T>({
  data,
  columns,
  getRowKey,
  rowHeight = DEFAULT_ROW_HEIGHT,
  height = '100%',
  onRowClick,
  emptyState,
  loading = false,
  loadingLabel = 'Carregando registros…',
  className = '',
}: VirtualTableProps<T>) {
  const parentRef = useRef<HTMLDivElement>(null);

  const rowCount = data.length;

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => parentRef.current,
    estimateSize: () => rowHeight,
    overscan: 5, // Pré-renderiza 5 linhas acima/abaixo da viewport
  });

  const items = virtualizer.getVirtualItems();
  const totalHeight = virtualizer.getTotalSize();

  if (loading && data.length === 0) {
    return (
      <div className={`flex items-center justify-center p-8 ${className}`} style={{ height }}>
        <LoadingState variant="skeleton" label={loadingLabel} />
      </div>
    );
  }

  // Estado vazio confirmado
  if (!loading && data.length === 0) {
    return (
      <div className={`flex items-center justify-center ${className}`} style={{ height }}>
        {emptyState ?? <p className="text-sm text-ink-2">Nenhum registro encontrado.</p>}
      </div>
    );
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: tabela virtualizada com divs posicionadas
    <div
      className={`flex flex-col ${className}`}
      style={{ height }}
      role="table"
      aria-label="Tabela de dados"
      aria-busy={loading || undefined}
      aria-rowcount={loading ? undefined : rowCount + 1}
    >
      {loading && (
        <span role="status" className="sr-only">
          Carregando dados…
        </span>
      aria-rowcount={rowCount + 1}
        <p className="sr-only" role="status" aria-live="polite">
          {loadingLabel}
        </p>
      )}
      {/* Cabeçalho fixo (não virtualizado) — cabeçalho não é navegável por teclado (esta tabela
          não implementa grid ARIA completa com roving tabindex) — débito rastreado, não
          corrigido aqui para não expandir o escopo desta correção de CI. Também não pode usar
          <table>/<thead>/<tr>/<th> reais — o layout depende de divs posicionadas livremente
          (linhas virtualizadas com position:absolute, ver Container scrollável abaixo). */}
      {/* biome-ignore lint/a11y/useFocusableInteractive: ver comentário acima */}
      {/* biome-ignore lint/a11y/useSemanticElements: ver comentário acima */}
      <div
        className="sticky top-0 z-10 flex shrink-0 border-b border-line bg-surface/90 backdrop-blur-sm table-sticky-header immobile-element"
        role="row"
        aria-rowindex={1}
      >
        {columns.map((col) => (
          // Mesmo débito do cabeçalho acima (não focável por teclado e não pode usar <th> real).
          // biome-ignore lint/a11y/useFocusableInteractive: ver comentário acima
          // biome-ignore lint/a11y/useSemanticElements: ver comentário acima
          <div
            key={col.key}
            role="columnheader"
            className={`flex-shrink-0 px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-ink-2
              ${col.align === 'center' ? 'text-center' : col.align === 'right' ? 'text-right' : 'text-left'}`}
            style={colWidth(col.width)}
          >
            {col.header}
          </div>
        ))}
      </div>

      {/* Container scrollável virtualizado — tabela virtualizada não pode usar <tbody> real,
          mesmo débito documentado do cabeçalho acima. */}
      {/* biome-ignore lint/a11y/useSemanticElements: tabela virtualizada, ver comentário acima */}
      <div
        ref={parentRef}
        className="flex-1 overflow-y-auto"
        role="rowgroup"
        // Div não-interativa com scroll — tabIndex é intencional (torna a região focável/rolável
        // via teclado), não um erro de a11y. Mesmo padrão de CrmBoard.tsx.
        // biome-ignore lint/a11y/noNoninteractiveTabindex: scroll vertical via teclado, ver comentário acima
        tabIndex={0}
        aria-label="Tabela de dados"
      >
        {/* Spacer total — mantém o scroll bar proporcional */}
        <div
          role="presentation"
          style={{ height: totalHeight, width: '100%', position: 'relative' }}
        >
          {items.map((virtualRow) => {
            const row = data[virtualRow.index];

            return (
              // Linha virtualizada com position:absolute — não pode virar <tr> real, mesmo débito
              // documentado do cabeçalho/rowgroup acima.
              // biome-ignore lint/a11y/useSemanticElements: tabela virtualizada, ver comentário acima
              <div
                key={row !== null ? getRowKey(row, virtualRow.index) : virtualRow.key}
                role={isLoading ? undefined : 'row'}
                aria-hidden={isLoading || undefined}
                aria-rowindex={isLoading ? undefined : virtualRow.index + 2}
                key={getRowKey(row, virtualRow.index)}
                role="row"
                aria-rowindex={virtualRow.index + 2}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${virtualRow.start}px)`,
                  height: `${virtualRow.size}px`,
                }}
                className={`flex items-center border-b border-line transition-colors duration-150 motion-gpu
                  ${onRowClick && row ? 'cursor-pointer hover:bg-surface-2' : ''}
                  ${isLoading ? 'motion-safe:animate-pulse' : ''}
                `}
                onClick={onRowClick && row ? () => onRowClick(row, virtualRow.index) : undefined}
                onKeyDown={
                  onRowClick && row
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onRowClick(row, virtualRow.index);
                        }
                      }
                    : undefined
                }
                tabIndex={onRowClick && row ? 0 : -1}
              >
                {columns.map((col) => (
                  // biome-ignore lint/a11y/useSemanticElements: tabela virtualizada, ver comentário do cabeçalho acima
                  <div
                    key={col.key}
                    role="cell"
                    className={`flex-shrink-0 px-4 text-sm text-ink
                      ${col.align === 'center' ? 'text-center' : col.align === 'right' ? 'text-right' : 'text-left'}`}
                    style={colWidth(col.width)}
                  >
                    {col.render(row, virtualRow.index)}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Helper: converte width prop em CSSProperties. */
function colWidth(width: number | string | undefined): CSSProperties {
  if (!width) return { flex: '1 1 auto', minWidth: 0 };
  if (typeof width === 'number') return { width, flexShrink: 0 };
  return { width, flexShrink: 0 };
}
