import { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext.js';
import { canAccessMesaTratamento, hasRequiredRole } from '../../lib/auth/authorization.js';
import { SoundFX } from '../../lib/soundEffects.js';
import { BirthHubLogo } from '../brand/BirthHubLogo.js';
import { Icon3D } from '../icons/Icon3D.js';
import {
  getActiveModuleId,
  getRailModules,
  resolveModuleHome,
  type ModuleNavPermissions,
  type ProductModule,
} from './moduleRegistry.js';

interface ModuleRailProps {
  /** Painel contextual recolhido — rail ganha o botão de reabrir. */
  panelCollapsed: boolean;
  onTogglePanel: () => void;
  /** id do painel contextual controlado pelo toggle (aria-controls). */
  panelId?: string;
}

const ITEM_EASE =
  'motion-safe:transition-[transform,opacity,background-color,border-color,box-shadow,color] motion-safe:duration-[var(--dur-base)] motion-safe:ease-[var(--ease-enter)]';

const RAIL_BUTTON = `relative grid h-11 w-11 place-items-center rounded-[12px] border border-transparent text-ink-2 hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${ITEM_EASE}`;

type PanelAccent = 'cyan' | 'pink' | 'gold' | 'iris';

function railAccentClass(accent: PanelAccent, active: boolean): string {
  if (!active) return '';
  switch (accent) {
    case 'cyan':
      return 'bg-brand/12 text-neon-cyan border-brand/40 shadow-[0_0_14px_color-mix(in_srgb,var(--color-brand)_25%,transparent)]';
    case 'pink':
      return 'bg-brand-2/12 text-neon-pink border-brand-2/40 shadow-[0_0_14px_color-mix(in_srgb,var(--color-brand-2)_25%,transparent)]';
    case 'gold':
      return 'bg-neon-gold/12 text-neon-gold border-neon-gold/40 shadow-[0_0_14px_color-mix(in_srgb,var(--color-neon-gold)_25%,transparent)]';
    case 'iris':
      return 'bg-iris/12 text-neon-iris border-iris/40 shadow-[0_0_14px_color-mix(in_srgb,var(--color-iris)_25%,transparent)]';
  }
}

function activeBarClass(accent: PanelAccent): string {
  switch (accent) {
    case 'cyan':
      return 'bg-brand shadow-[0_0_10px_var(--color-brand)]';
    case 'pink':
      return 'bg-brand-2 shadow-[0_0_10px_var(--color-brand-2)]';
    case 'gold':
      return 'bg-neon-gold shadow-[0_0_10px_var(--color-neon-gold)]';
    case 'iris':
      return 'bg-iris shadow-[0_0_10px_var(--color-iris)]';
  }
}

/**
 * Rail global de módulos — substitui a sidebar de ~30 itens. Cada botão é um
 * dos 11 módulos oficiais (P01–P08, M09–M11) ou o Hub Central (logo).
 * Ícones-only por definição: rótulos vivem no tooltip e no painel contextual.
 */
export function ModuleRail({ panelCollapsed, onTogglePanel, panelId }: ModuleRailProps) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const activeModuleId = getActiveModuleId(pathname);
  const isHub = activeModuleId === 'hub';

  const { currentUser, isAdmin, canAccessCommercialIntelligence, canAccessCopilotoIa } = useAuth();
  const canManageOperations =
    !!currentUser && hasRequiredRole(currentUser.role, ['ADMIN', 'GESTOR']);

  const permissions = useMemo<ModuleNavPermissions>(
    () => ({
      canAccessCommercialIntelligence,
      canAccessCopilotoIa,
      canAccessMesaTratamento: !!currentUser && canAccessMesaTratamento(currentUser.role),
      canManageOperations,
      isAdmin,
    }),
    [
      canAccessCommercialIntelligence,
      canAccessCopilotoIa,
      canManageOperations,
      currentUser,
      isAdmin,
    ],
  );
  const modules = useMemo(() => getRailModules(permissions), [permissions]);

  const goHome = () => {
    SoundFX.play('navigate');
    void navigate('/app');
  };

  const openModule = (module: ProductModule) => {
    // Home resolvida por permissão: nunca navegar para uma home gated que este
    // usuário não pode abrir (ex.: P07 /app/integrations para não-operations).
    const home = resolveModuleHome(module, permissions);
    if (!home || (module.id === activeModuleId && !module.external)) return;
    SoundFX.play('navigate');
    if (module.external) {
      // M11 Social Selling é rota top-level própria (RequireModuleAccess).
      window.location.assign(home);
      return;
    }
    void navigate(home);
  };

  return (
    <nav
      aria-label="Módulos do Birth Hub 360°"
      className="bh-module-rail relative z-30 flex h-full w-[68px] shrink-0 flex-col items-center gap-1 border-r py-3"
    >
      {/* Hub Central — logo */}
      <button
        type="button"
        onClick={goHome}
        title="Hub Central — Visão Geral"
        aria-label="Hub Central — Visão Geral"
        aria-current={isHub ? 'page' : undefined}
        data-testid="module-rail-hub"
        className={`${RAIL_BUTTON} ${isHub ? railAccentClass('gold', true) : ''}`}
      >
        {isHub && (
          <span
            aria-hidden="true"
            className={`absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full ${activeBarClass('gold')}`}
          />
        )}
        <BirthHubLogo
          variant="mark"
          animated={false}
          className="h-6 w-6 drop-shadow-[0_0_10px_color-mix(in_srgb,var(--brand)_50%,transparent)]"
        />
      </button>

      <div
        aria-hidden="true"
        className="my-1 h-px w-8 rounded-full bg-gradient-to-r from-transparent via-line/60 to-transparent"
      />

      {/* 11 módulos oficiais */}
      <div className="flex flex-1 flex-col items-center gap-1 overflow-y-auto scrollbar-thin scrollbar-track-transparent scrollbar-thumb-line px-1.5">
        {modules.map((module) => {
          const Icon = module.icon;
          const isActive = activeModuleId === module.id;
          const isMobileOnly = module.availability === 'mobile';
          const accent = moduleAccent(module.accent);
          return (
            <button
              key={module.id}
              type="button"
              onClick={() => openModule(module)}
              disabled={isMobileOnly}
              aria-disabled={isMobileOnly || undefined}
              title={
                isMobileOnly
                  ? `${module.label} — disponível no aplicativo mobile`
                  : `${module.label} — ${module.tagline}`
              }
              aria-label={module.label}
              aria-current={isActive ? 'page' : undefined}
              data-testid={`module-rail-${module.id}`}
              className={`${RAIL_BUTTON} ${railAccentClass(accent, isActive)} ${
                isMobileOnly ? 'opacity-50 cursor-not-allowed' : ''
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className={`absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full ${activeBarClass(accent)}`}
                />
              )}
              <Icon3D tone={accent} size="sm" active={isActive}>
                <Icon isActive={isActive} className="h-5 w-5" aria-hidden="true" />
              </Icon3D>
            </button>
          );
        })}
      </div>

      {/* Toggle do painel contextual */}
      <button
        type="button"
        onClick={onTogglePanel}
        title={panelCollapsed ? 'Expandir navegação do módulo' : 'Recolher navegação do módulo'}
        aria-label={
          panelCollapsed ? 'Expandir navegação do módulo' : 'Recolher navegação do módulo'
        }
        aria-expanded={!panelCollapsed}
        aria-controls={panelId}
        data-testid="module-rail-toggle-panel"
        className={RAIL_BUTTON}
      >
        <PanelToggleIcon collapsed={panelCollapsed} />
      </button>
    </nav>
  );
}

function moduleAccent(accent: ProductModule['accent']): PanelAccent {
  switch (accent) {
    case 'gold':
      return 'gold';
    case 'iris':
    case 'violet':
      return 'iris';
    case 'red':
      return 'pink';
    case 'slate':
      return 'cyan';
    default:
      return 'cyan';
  }
}

function PanelToggleIcon({ collapsed }: { collapsed: boolean }) {
  // Chevron duplo simples — sem dependência de ícone extra.
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`h-4 w-4 ${collapsed ? '' : 'rotate-180'}`}
      aria-hidden="true"
    >
      <path d="m14 17 5-5-5-5" />
      <path d="m8 17-5-5 5-5" />
    </svg>
  );
}
