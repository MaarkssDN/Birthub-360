import type { ComponentType } from 'react';
import type React from 'react';
import { type ComponentType, type KeyboardEvent, useRef } from 'react';
import { SoundFX } from '../../lib/soundEffects.js';
import { cn } from '../../lib/utils.js';

/* Novo primitivo — navegação em cards grandes (ícone + título + subtítulo), usado como troca de
   aba/seção quando cada opção carrega contexto suficiente pra merecer um card em vez de um tab
   de texto simples (ex.: home do portal, hub de relatórios). */
export interface TabCardItem {
  id: string;
  icon: ComponentType<{ className?: string }>;
  title: string;
  subtitle?: string;
}

export function TabNavCards({
  items,
  activeId,
  onSelect,
  ariaLabel = 'Navegação',
  ariaLabel = 'Seções',
}: {
  items: TabCardItem[];
  activeId: string;
  onSelect: (id: string) => void;
  ariaLabel?: string;
}) {
  // Sem tabpanel renderizado por este primitivo, role=tab seria inválido: fieldset/legenda
  // (grupo nativo) de botões de seleção (aria-pressed). Setas/Home/End movem foco e
  // seleção como atalho.
  const onKeyDown = (e: React.KeyboardEvent<HTMLFieldSetElement>) => {
    const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const idx = Math.max(
      0,
      items.findIndex((i) => i.id === activeId),
    );
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : (idx + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + items.length) %
            items.length;
    onSelect(items[next].id);
    e.currentTarget.querySelectorAll<HTMLElement>('button')[next]?.focus();
  };
  return (
    <fieldset
      onKeyDown={onKeyDown}
      className="m-0 grid min-w-0 grid-cols-1 gap-3.5 border-0 p-0 sm:grid-cols-2 lg:grid-cols-4"
    >
      <legend className="sr-only">{ariaLabel}</legend>
      {items.map((item) => {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.id === activeId),
  );

  // APG tabs: só a aba ativa entra no Tab; setas/Home/End movem e ativam.
  const handleKeyDown = (event: KeyboardEvent, index: number) => {
    let next: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = (index + 1) % items.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = (index - 1 + items.length) % items.length;
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = items.length - 1;
    }
    if (next === null) return;
    event.preventDefault();
    tabRefs.current[next]?.focus();

    <div
      role="tablist"
      aria-label={ariaLabel}
      className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4"
      {items.map((item, index) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            type="button"
            aria-pressed={active}
            role="tab"
            aria-selected={active}
            tabIndex={index === activeIndex ? 0 : -1}
            onKeyDown={(event) => handleKeyDown(event, index)}
            onMouseEnter={() => {
              SoundFX.play('hover');
            }}
            onClick={() => {
              SoundFX.play('navigate');
              onSelect(item.id);
            }}
            className={cn(
              'group relative flex items-center gap-3.5 overflow-hidden rounded-2xl border border-line bg-surface p-4 px-5 text-left shadow-sm transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-300 motion-safe:hover:scale-[1.02] motion-safe:hover:-translate-y-0.5 motion-safe:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg cursor-pointer',
              'group relative flex items-center gap-3.5 overflow-hidden rounded-2xl border border-line bg-surface p-4 px-5 text-left shadow-sm motion-safe:transition-all motion-safe:duration-300 motion-safe:hover:scale-[1.02] motion-safe:hover:-translate-y-0.5 motion-safe:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface cursor-pointer',
              active
                ? 'border-brand/60 bg-surface-elevated shadow-md'
                : 'hover:border-line-strong hover:bg-surface-interactive hover:shadow-md',
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                'absolute inset-x-0 top-0 h-[2px] transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-300',
                'absolute inset-x-0 top-0 h-0.5 motion-safe:transition-all motion-safe:duration-300',
                active
                  ? 'bg-gradient-to-r from-brand to-brand-2'
                  : 'bg-transparent group-hover:bg-brand/20',
              )}
            />
            <span
              aria-hidden="true"
              className={cn(
                'flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] border transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-300 motion-safe:group-hover:scale-110 motion-safe:group-hover:rotate-3',
                'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border motion-safe:transition-all motion-safe:duration-300 motion-safe:group-hover:scale-110 motion-safe:group-hover:rotate-3',
                active
                  ? 'scale-105 bg-brand text-on-brand border-transparent shadow-sm'
                  : 'bg-brand/10 text-brand border-transparent group-hover:bg-brand/20',
              )}
            >
              <item.icon className="h-5 w-5" />
            </span>
            <span className="min-w-0">
              <span
                className={cn(
                  'block text-base font-bold tracking-tight motion-safe:transition-colors group-hover:text-ink',
                  active ? 'text-ink font-extrabold' : 'text-ink-2',
                )}
              >
                {item.title}
              </span>
              {item.subtitle && (
                <span className="mt-0.5 block text-xs leading-snug text-ink-2 opacity-80">
                  {item.subtitle}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </fieldset>
  );
}
