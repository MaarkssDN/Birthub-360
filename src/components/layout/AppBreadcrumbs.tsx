import { ChevronRight, Home } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { cn } from '../../lib/utils.js';
import { TAB_META, type TabType } from './tabMeta.js';
import { resolveSettingsPillarSlug, SETTINGS_PILLAR_LABEL } from './settingsPillarNav.js';

export interface BreadcrumbItem {
  label: string;
  href?: string;
  current?: boolean;
}

interface AppBreadcrumbsProps {
  className?: string;
  items?: BreadcrumbItem[];
}

/**
 * Mapeia caminhos conhecidos do /app/* para labels legíveis e acessíveis.
 */
const SEGMENT_LABEL: Record<string, string> = {
  accounts: 'Contas',
  'pending-actions': 'Ações pendentes',
};
const ENTITY_LABEL: Record<string, string> = { accounts: 'Conta' };
// Segmento dinâmico (uuid/numérico/hash longo) não é label: expor o id cru
// na trilha não orienta e vaza identificador interno na UI.
function isDynamicSegment(seg: string): boolean {
  return (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg) ||
    /^\d+$/.test(seg) ||
    /^[0-9a-f]{16,}$/i.test(seg)
  );
}
function safeDecode(seg: string): string {
  try { return decodeURIComponent(seg); } catch { return seg; }
}

function resolveAutoBreadcrumbs(pathname: string): BreadcrumbItem[] {
const ID_LIKE_SEGMENT =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_SEGMENT = /^\d+$/;
/**
 * Prefixos intermediários que SÃO rotas reais em AppLayout. Fora desta lista o
 * breadcrumb não linka: o link antigo apontava para caminhos inexistentes
 * (ex.: /app/market-intelligence/accounts, sem :id) que caíam no catch-all
 * para /app, e o último item exibia o id cru da conta.
 */
const LINKABLE_PREFIXES = new Set([
  'market-intelligence',
  'intelligence',
  'signals-risks',
  'prospect',
  'settings',
]);
export function resolveAutoBreadcrumbs(pathname: string): BreadcrumbItem[] {
  const cleanPath = pathname.replace(/^\/+/, '').replace(/\/+$/, '');
  const segments = cleanPath.split('/');

  if (segments.length <= 1 && (segments[0] === 'app' || !segments[0])) {
    return [{ label: 'Visão Geral', current: true }];
  }

  // Remove o prefixo 'app' se presente
  const appSegments = segments[0] === 'app' ? segments.slice(1) : segments;

  // MEL-30/Onda 4 (revisão 24, achado A1): /app/settings/pillars/<slug> tem trilha
  // própria — Início › Ajustes Globais › <Pilar>. Sem este atalho o loop abaixo
  // geraria "settings / pillars / hub" e o slug 'hub' cairia na regra
  // 'hub'→"Hub de Inteligência", que pertence à rota market-intelligence/hub.
  // Slug inválido/ausente resolve para 'hub' — mesmo destino do <Navigate> do
  // PillarSettingsHub, então o breadcrumb já antecipa o pilar correto.
  if (appSegments[0] === 'settings' && appSegments[1] === 'pillars') {
    const slug = resolveSettingsPillarSlug(appSegments[2]);
    return [
      { label: 'Início', href: '/app' },
      { label: 'Ajustes Globais', href: '/app/settings' },
      { label: SETTINGS_PILLAR_LABEL[slug], current: true },
    ];
  }

  // Conta 360: /app/market-intelligence/accounts/:id — 'accounts' sem id não é
  // rota e o id não é label; trilha é Início › Inteligência de Mercado › Conta 360.
  if (appSegments[0] === 'market-intelligence' && appSegments[1] === 'accounts') {
    return [
      { label: 'Início', href: '/app' },
      { label: 'Inteligência de Mercado', href: '/app/market-intelligence' },
      { label: 'Conta 360', current: true },
    ];
  }

  const breadcrumbs: BreadcrumbItem[] = [{ label: 'Início', href: '/app' }];

  let accumulatedPath = '/app';

  for (let i = 0; i < appSegments.length; i++) {
    const seg = safeDecode(appSegments[i]);
    accumulatedPath += `/${appSegments[i]}`;
    const isLast = i === appSegments.length - 1;
    const nextIsDynamic = !isLast && isDynamicSegment(safeDecode(appSegments[i + 1]));

    const tabMeta = TAB_META[seg as TabType];
    let label = SEGMENT_LABEL[seg] ?? (tabMeta ? tabMeta.label : seg.replace(/-/g, ' '));
    if (isDynamicSegment(seg)) {
      label = ENTITY_LABEL[safeDecode(appSegments[i - 1] ?? '')] ?? 'Detalhes';
    }
    // Tenta obter label via TAB_META se for tab conhecido; id cru nunca é label.
    let label = tabMeta
      ? tabMeta.label
      : ID_LIKE_SEGMENT.test(seg) || NUMERIC_SEGMENT.test(seg)
        ? 'Detalhe'
        : seg.replace(/-/g, ' ');

    // Normalização amigável de casos específicos
    if (seg === 'hub') label = 'Hub de Inteligência';
    if (seg === 'inteligente') label = 'Prospecção Inteligente';
    if (seg === 'market-intelligence') label = 'Inteligência de Mercado';

    // Capitalização de fallback
    label = label.charAt(0).toUpperCase() + label.slice(1);

    const relativePath = accumulatedPath.replace(/^\/app\//, '');
    const linkable =
      !isLast &&
      (LINKABLE_PREFIXES.has(relativePath) ||
        (i === 0 && !!TAB_META[seg as TabType]));
    breadcrumbs.push({
      label,
      href: isLast || nextIsDynamic ? undefined : accumulatedPath,
      href: linkable ? accumulatedPath : undefined,
      current: isLast,
    });
  }

  return breadcrumbs;
}

export function AppBreadcrumbs({ className, items }: AppBreadcrumbsProps) {
  const location = useLocation();
  const breadcrumbItems = items ?? resolveAutoBreadcrumbs(location.pathname);

  return (
    <nav
      aria-label="Navegação estrutural"
      className={cn('flex items-center text-xs text-ink-2 font-medium', className)}
    >
      <ol className="flex items-center gap-1.5 flex-wrap">
        {breadcrumbItems.map((item, index) => {
          const isFirst = index === 0;
          return (
            <li key={`${item.label}-${index}`} className="flex items-center gap-1.5">
              {!isFirst && (
                <ChevronRight className="h-3.5 w-3.5 text-ink-2/40 shrink-0" aria-hidden="true" />
              )}
              {item.current ? (
                <span aria-current="page" title={item.label} className="font-semibold text-ink truncate max-w-[200px] inline-flex items-center min-h-[44px]">
                  {item.label}
                </span>
              ) : item.href ? (
                <Link
                  to={item.href}
                  title={item.label}
                  className="hover:text-brand transition-colors inline-flex items-center gap-1 text-ink-2 truncate max-w-[150px] min-h-[44px] px-1 -mx-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                >
                  {isFirst && <Home className="h-3 w-3 shrink-0" aria-hidden="true" />}
                  <span>{item.label}</span>
                </Link>
              ) : (
                <span title={item.label} className="text-ink-2 truncate max-w-[150px] inline-flex items-center min-h-[44px]">{item.label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
