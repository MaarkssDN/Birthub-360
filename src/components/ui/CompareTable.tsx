import { Fragment, type ReactNode } from 'react';
import { cn } from '../../lib/utils.js';

/* Novo primitivo — tabela comparativa com linhas de grupo e células marcadas melhor/pior
   (equivalente tabular ao CompareBar, pra métricas melhor lidas em grade do que em barra). */
export interface CompareTableColumn {
  key: string;
  label: string;
}

export interface CompareTableCell {
  value: ReactNode;
  tone?: 'melhor' | 'pior' | 'neutral';
}

export interface CompareTableRow {
  id: string;
  /** Rótulo do grupo — quando muda em relação à linha anterior, insere um separador de seção. */
  group?: string;
  label: string;
  cells: CompareTableCell[];
}

export function CompareTable({
  columns,
  rows,
}: {
  columns: CompareTableColumn[];
  rows: CompareTableRow[];
}) {
  let lastGroup: string | undefined;
  return (
    // biome-ignore lint/a11y/useSemanticElements: região rolável genérica de propósito — section/fieldset criariam landmark/semântica de formulário indevida (mesmo padrão de CrmBoard.tsx).
    <div
      role="group"
      aria-label="Tabela comparativa com rolagem horizontal"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: scroll horizontal precisa ser focável por teclado (axe scrollable-region-focusable, WCAG 2.1.1).
      tabIndex={0}
      className="overflow-x-auto rounded-xl border border-line focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
    >
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">
          Tabela comparativa de métricas por coluna; células marcadas como melhor ou pior valor.
        </caption>
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky top-0 bg-surface px-2 py-2 text-left text-xs font-bold uppercase tracking-wide text-ink-2"
            >
              Métrica
            </th>
            {columns.map((col) => (
              <th
                key={col.key}
                scope="col"
                className="sticky top-0 bg-surface px-2 py-2 text-right text-xs font-bold uppercase tracking-wide text-ink-2"
              >
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const showGroup = row.group && row.group !== lastGroup;
            lastGroup = row.group;
            return (
              <Fragment key={row.id}>
                {showGroup && (
                  <tr key={`${row.id}-group`}>
                    <th
                      scope="rowgroup"
                      colSpan={columns.length + 1}
                      className="rounded-[6px] bg-brand/[0.08] px-2 pb-1.5 pt-2.5 text-left text-[10px] font-black uppercase tracking-wide text-brand"
                      scope="colgroup"
                      className="rounded-md bg-brand/[0.08] px-2 pb-1.5 pt-2.5 text-left text-xs font-black uppercase tracking-wide text-brand"
                    >
                      {row.group}
                    </th>
                  </tr>
                )}
                <tr className="border-b border-line last:border-b-0">
                  <th scope="row" className="px-2 py-2 text-left align-top font-semibold text-ink">
                    {row.label}
                  </th>
                  {row.cells.map((cell, i) => (
                    <td
                      key={columns[i]?.key ?? i}
                      className={cn(
                        'px-2 py-2 text-right align-top font-mono tabular-nums',
                        cell.tone === 'melhor' && 'font-bold text-ok-active dark:text-ok',
                        cell.tone === 'pior' && 'font-bold text-critical',
                      )}
                    >
                      {cell.value}
                      {/* Tom melhor/pior não pode ser só cor. */}
                      {cell.tone === 'melhor' && <span className="sr-only"> (melhor valor)</span>}
                      {cell.tone === 'pior' && <span className="sr-only"> (pior valor)</span>}
                    </td>
                  ))}
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
