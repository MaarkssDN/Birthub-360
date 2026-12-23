import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { deriveActiveTabFromPath } from '../settingsPillarNav.js';
import type { TabType } from '../tabMeta.js';
import { TAB_META } from '../tabMeta.js';

/**
 * Foco + título por troca de rota (gap id3861, Noa 31).
 *
 * O MainLayout já fazia título/foco por `activeTab` dentro de /app/* — mas
 * subrota na mesma aba (lista→detalhe) não refocava, e tudo fora do shell
 * (públicas, /design-lab, /social-selling, /setup) herdava título stale e
 * não movia o foco: leitor de tela não era avisado da troca de página.
 *
 * Este hook roda no nível do <Routes> (App) e reage só a `pathname`:
 * - mudança só de query (?lead=, filtros) NÃO rouba foco nem troca título;
 * - navegação com âncora (#secao) preserva o destino da âncora — título
 *   atualiza, foco não é movido para o main;
 * - no mount inicial só define o título (deep link/autofocus da página
 *   preservados); o foco move apenas nas trocas seguintes;
 * - alvo do foco: #main-content, senão <main>, senão o primeiro <h1>
 *   (rotas públicas ganharam main#main-content nos heads id3848/id3857;
 *   o fallback cobre o que ainda não tem). Conteúdo lazy pode montar
 *   depois da troca: tenta de imediato, no próximo frame e após 300 ms.
 */

const BRAND = 'Birth Hub 360°';

const STATIC_TITLES: Record<string, string> = {
  '/': BRAND,
  '/welcome': BRAND,
  '/landing-new': BRAND,
  '/login': `Entrar — ${BRAND}`,
  '/reset-password': `Redefinir senha — ${BRAND}`,
  '/privacy': `Privacidade — ${BRAND}`,
  '/terms': `Termos de uso — ${BRAND}`,
  '/privacidade/dsr/verificar': `Verificar solicitação de privacidade — ${BRAND}`,
  '/privacidade/dsr/acompanhamento': `Acompanhar solicitação de privacidade — ${BRAND}`,
  '/setup': `Configuração inicial — ${BRAND}`,
  '/social-selling': `Social Selling — ${BRAND}`,
};

/**
 * Overrides por pathname dentro de /app (gap2 id4168): rotas sem entrada no
 * TAB_META derivavam a aba `dashboard` e o título anunciava "Command Center"
 * em páginas que não são o dashboard. Nomes tirados do h1/h2 real de cada
 * página; conferidos antes do TAB_META.
 */
const APP_TITLES: Record<string, string> = {
  '/app': `Central de Módulos — ${BRAND}`,
  '/app/home': `Central de Módulos — ${BRAND}`,
  '/app/pending-actions': `Inbox de Aprovação Humana (HITL) — ${BRAND}`,
  '/app/intelligence/pending-actions': `Inbox de Aprovação Humana (HITL) — ${BRAND}`,
  '/app/war-room': `Arena Interativa de War Room — ${BRAND}`,
  '/app/failover': `Visualizador de Failover Multi-Região — ${BRAND}`,
  '/app/resilience': `Visualizador de Failover Multi-Região — ${BRAND}`,
  '/app/characters': `Central de Personagens e Agentes — ${BRAND}`,
};

export function titleForPathname(pathname: string): string {
  const exact = STATIC_TITLES[pathname] ?? APP_TITLES[pathname];
  if (exact) return exact;
  if (pathname.startsWith('/book/')) return `Agendamento — ${BRAND}`;
  if (pathname.startsWith('/design-lab/')) return `Design Lab — ${BRAND}`;
  if (pathname === '/app' || pathname.startsWith('/app/')) {
    const meta = TAB_META[deriveActiveTabFromPath(pathname) as TabType] ?? TAB_META.dashboard;
    return `${meta.label} — ${BRAND}`;
  }
  return BRAND;
}

function focusRouteTarget(): boolean {
  const target =
    document.getElementById('main-content') ??
    document.querySelector('main') ??
    document.querySelector('h1');
  if (!target) return false;
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  (target as HTMLElement).focus({ preventScroll: true });
  return document.activeElement === target;
}

export function useRouteFocusTitle(): void {
  const { pathname, hash } = useLocation();
  const firstRenderRef = useRef(true);
  // hash lido no momento da troca de pathname; mudança só de hash não
  // dispara o efeito (dep é só pathname) e não rouba o foco da âncora.
  const hashRef = useRef(hash);
  hashRef.current = hash;

  useEffect(() => {
    document.title = titleForPathname(pathname);
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    if (hashRef.current) return;
    if (focusRouteTarget()) return;
    let raf = 0;
    let timer = 0;
    raf = requestAnimationFrame(() => {
      if (!focusRouteTarget()) {
        timer = window.setTimeout(focusRouteTarget, 300);
      }
    });
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [pathname]);
}
