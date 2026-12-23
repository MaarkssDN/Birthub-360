import { motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, Bell, LogOut, Menu, Moon, Search, Sun, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext.js';
import { useTheme } from '../../contexts/ThemeContext.js';
import { notificationsApi } from '../../features/notifications/notifications.api.js';
import { useLiveClock } from '../../hooks/useLiveClock.js';
import { OPEN_COMMAND_PALETTE_EVENT } from '../../lib/paletteIntent.js';
import { SoundFX } from '../../lib/soundEffects.js';
import { BirthHubLogo } from '../brand/BirthHubLogo.js';
import { Icon3D } from '../icons/Icon3D.js';
import { AppBreadcrumbs } from './AppBreadcrumbs.js';
import { OfflineBadge, SyncIndicator } from './SyncIndicator.js';
import { TAB_META, type TabType } from './tabMeta.js';

/**
 * Rótulo do atalho da palette conforme a plataforma (id4327): o kbd era
 * "⌘K" fixo, mas no Windows/Linux o atalho real é Ctrl+K — o usuário não
 * via o próprio atalho. Apple (Mac/iPhone/iPad) → ⌘K; demais → Ctrl+K.
 */
export function commandPaletteShortcutLabel(
  platform: string =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData
      ?.platform ??
    navigator.platform ??
    navigator.userAgent,
): string {
  return /mac|iphone|ipad|ipod/i.test(platform) ? '⌘K' : 'Ctrl+K';
}

interface AppTopbarProps {
  activeTab: TabType;
  /** Abre a Sidebar off-canvas em telas < md. */
  onOpenMobileNav?: () => void;
  /** Estado do drawer mobile — anunciado via aria-expanded no botão do menu. */
  mobileNavOpen?: boolean;
}

export function AppTopbar({ activeTab, onOpenMobileNav, mobileNavOpen = false }: AppTopbarProps) {
  const now = useLiveClock();
  const reduceMotion = useReducedMotion();
  const { currentUser, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  // Home real do CRM — não faz sentido oferecer "Voltar" aqui. Qualquer outro módulo mostra o
  // botão: cobre as ~46 rotas de /app/* com uma única fonte (nenhuma tela precisa reimplementar
  // seu próprio botão de voltar, ver duplicação ad-hoc em CompanyDetail/ProspectingToolsHub/etc.).
  const isHome = location.pathname === '/app' || location.pathname === '/app/dashboard';
  const handleBack = () => {
    SoundFX.play('navigate');
    // `location.key === 'default'` = primeira entrada desta sessão do router (deep link direto,
    // sem histórico interno para voltar) — nesse caso `navigate(-1)` sairia do app para o que
    // veio antes no histórico do navegador. Cai pro dashboard, que é sempre um "voltar" seguro.
    if (location.key !== 'default') navigate(-1);
    else navigate('/app');
  };
  const meta = TAB_META[activeTab] ?? TAB_META.dashboard;
  const Icon = meta.icon;
  const [soundEnabled, setSoundEnabled] = useState(() => SoundFX.isEnabled());
  const [shortcutLabel] = useState(() => commandPaletteShortcutLabel());

  // Contagem real de não lidas — GET /api/notifications?unread=1 (mesmo endpoint usado pela
  // tela de Notificações). Sem isso o sino era cenográfico: nenhum clique navegava e o ponto
  // vermelho aparecia sempre, mesmo com a caixa zerada. Recarrega ao montar e ao focar a aba
  // (sem polling contínuo — este produto evita loop/timer sem necessidade comprovada, ver
  // CLAUDE.md seção 8/11) para refletir notificações lidas/criadas em outra aba ou sessão.
  const [unreadCount, setUnreadCount] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const loadUnread = async () => {
      try {
        const { unread } = await notificationsApi.list(true);
        if (!cancelled) setUnreadCount(unread);
      } catch {
        // Falha ao consultar não derruba o topbar — o sino continua navegando de verdade,
        // só fica sem o indicador até a próxima tentativa bem-sucedida.
        if (!cancelled) setUnreadCount(0);
      }
    };
    void loadUnread();
    window.addEventListener('focus', loadUnread);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', loadUnread);
    };
  }, []);

  const dateLabel = now.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'short',
  });
  const timeLabel = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const userInitial = currentUser?.name?.charAt(0).toUpperCase() || 'U';
  // Foto configurada em Settings (User.image) aparece no topbar; se a URL
  // falhar, volta para a inicial em vez de mostrar imagem quebrada.
  const [avatarFailed, setAvatarFailed] = useState(false);
  useEffect(() => setAvatarFailed(false), [currentUser?.image]);
  const avatarImage = currentUser?.image && !avatarFailed ? currentUser.image : null;

  const toggleSound = () => {
    const next = !soundEnabled;
    SoundFX.setEnabled(next);
    setSoundEnabled(next);
  };

  return (
    <header className="bh-topbar relative sticky top-0 z-20 flex h-14 sm:h-16 shrink-0 items-center gap-1.5 sm:gap-2.5 border-b px-2.5 sm:px-6 overflow-x-clip immobile-element">
      <button
        type="button"
        onClick={onOpenMobileNav}
        className="flex h-10 w-10 sm:h-9 sm:w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-[color:var(--color-text-secondary)] motion-safe:transition-all motion-safe:duration-[var(--dur-base)] hover:bg-[color:var(--surface-2)] hover:text-[color:var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface lg:hidden"
        className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-[color:var(--color-text-secondary)] transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-[var(--dur-base)] hover:bg-[color:var(--surface-2)] hover:text-[color:var(--color-text-primary)] lg:hidden"
        className="flex h-11 w-11 sm:h-9 sm:w-9 pointer-coarse:h-11 pointer-coarse:w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[color:var(--color-text-secondary)] transition-all duration-[var(--dur-base)] hover:bg-[color:var(--surface-2)] hover:text-[color:var(--color-text-primary)] lg:hidden"
        aria-label="Abrir menu de navegação"
        className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-[color:var(--color-text-secondary)] transition-all duration-[var(--dur-base)] hover:bg-[color:var(--surface-2)] hover:text-[color:var(--color-text-primary)] lg:hidden"
        aria-expanded={mobileNavOpen}
        aria-controls="mobile-nav-drawer"
        aria-label={mobileNavOpen ? 'Fechar menu de navegação' : 'Abrir menu de navegação'}
        data-testid="topbar-open-mobile-nav"
      >
        <Menu className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
      </button>

      {!isHome && (
        <button
          type="button"
          onClick={handleBack}
          className="flex h-10 w-10 sm:h-9 sm:w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[color:var(--color-border-subtle)] text-[color:var(--color-text-secondary)] motion-safe:transition-all motion-safe:duration-[var(--dur-base)] hover:bg-[color:var(--surface-2)] hover:text-[color:var(--color-text-primary)] hover:border-[color:var(--color-brand-accent)] motion-safe:hover:-translate-x-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[color:var(--color-border-subtle)] text-[color:var(--color-text-secondary)] transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-[var(--dur-base)] hover:bg-[color:var(--surface-2)] hover:text-[color:var(--color-text-primary)] hover:border-[color:var(--color-brand-accent)] motion-safe:hover:-translate-x-0.5"
          className="flex h-11 w-11 sm:h-9 sm:w-9 pointer-coarse:h-11 pointer-coarse:w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[color:var(--color-border-subtle)] text-[color:var(--color-text-secondary)] transition-all duration-[var(--dur-base)] hover:bg-[color:var(--surface-2)] hover:text-[color:var(--color-text-primary)] hover:border-[color:var(--color-brand-accent)] hover:-translate-x-0.5"
          aria-label="Voltar"
          title="Voltar"
          data-testid="topbar-back"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        </button>
      )}

      <div className="flex min-w-0 flex-1 sm:flex-initial items-center gap-2 sm:gap-2.5 overflow-hidden">
        <BirthHubLogo
          variant="mark"
          animated
          className="h-7 w-7 sm:h-8 sm:w-8 shrink-0 drop-shadow-[0_0_12px_color-mix(in_srgb,var(--brand)_45%,transparent)]"
        />
        {/* Wordmark textual da marca no app (decisão Agente 31, jornada P01):
            a Fase 0 registrou que o topbar trazia só o símbolo, sem wordmark —
            não havia "Birth Hub 360°" em texto para avaliar no claro. O texto usa
            o token de título (legível nos dois temas, AA medido) e some abaixo de
            `md` para não disputar espaço com o título da página no celular. Não é
            a assinatura horizontal da landing (decisão de marca v9/v9.1, externa). */}
        <span className="hidden shrink-0 whitespace-nowrap font-display text-[15px] font-bold tracking-tight text-title-default md:block">
          Birth Hub 360°
        </span>
        <Icon3D size="sm" tone="cyan" className="border-brand/40">
          <Icon className="h-4 w-4 text-[color:var(--color-brand-accent)]" strokeWidth={1.5} />
        </Icon3D>
        <div className="flex min-w-0 flex-col leading-none overflow-hidden">
          <AppBreadcrumbs className="mb-1 hidden sm:flex" />
          <h1 className="truncate font-display text-sm sm:text-base text-brand-ink dark:text-brand font-bold">
            {meta.label}
          </h1>
        </div>
      </div>

      <button
        type="button"
        onClick={() => {
          SoundFX.play('focus');
          window.dispatchEvent(new Event(OPEN_COMMAND_PALETTE_EVENT));
        }}
        className="group ml-5 hidden max-w-md flex-1 items-center gap-3 rounded-full border border-[color:var(--color-border-strong)] bg-[color:var(--surface)]/70 px-4 py-2.5 text-[color:var(--color-text-secondary)] motion-safe:transition-all motion-safe:duration-[var(--dur-base)] hover:border-[color:var(--color-brand-accent)] hover:bg-[color:var(--surface)] hover:text-[color:var(--color-text-primary)] hover:shadow-[var(--shadow-card)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface lg:flex"
        className="group ml-5 hidden max-w-md flex-1 items-center gap-3 rounded-full border border-[color:var(--color-border-strong)] bg-[color:var(--surface)]/70 px-4 py-2.5 text-[color:var(--color-text-secondary)] transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-[var(--dur-slowest)] hover:border-[color:var(--color-brand-accent)] hover:bg-[color:var(--surface)] hover:text-[color:var(--color-text-primary)] hover:shadow-[var(--shadow-card)] lg:flex"
        data-testid="topbar-command-palette"
        aria-label="Abrir command palette (Buscar empresa, decisor ou comando)"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
      >
        <Search
          className="h-3.5 w-3.5 shrink-0 motion-safe:transition-all motion-safe:duration-[var(--dur-base)] group-hover:text-[color:var(--color-brand-accent)] motion-safe:group-hover:rotate-12"
          className="h-3.5 w-3.5 shrink-0 transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-[var(--dur-slowest)] group-hover:text-[color:var(--color-brand-accent)] motion-safe:group-hover:rotate-12"
          strokeWidth={1.5}
          aria-hidden="true"
        />
        <span className="text-xs font-sans">Buscar empresa, decisor ou comando…</span>
        <kbd
          aria-hidden="true"
          data-testid="topbar-command-palette-kbd"
          className="ml-auto rounded-full border border-[color:var(--color-border-strong)] bg-[color:var(--surface-2)] px-2 py-0.5 text-[9px] font-medium text-ink-2 transition-colors group-hover:border-[color:var(--color-brand-accent)]"
        >
          {shortcutLabel}
        </kbd>
      </button>

      {/* Busca global tocável abaixo de lg (id4327): o botão largo é hidden lg:flex
          e sem este gatilho o celular só tinha Ctrl/⌘+K físico. Mesmo evento. */}
      <button
        type="button"
        onClick={() => {
          SoundFX.play('focus');
          window.dispatchEvent(new Event(OPEN_COMMAND_PALETTE_EVENT));
        }}
        className="ml-auto flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[color:var(--color-border-subtle)] text-[color:var(--color-text-secondary)] transition-all duration-[var(--dur-base)] hover:border-[color:var(--color-brand-accent)] hover:text-[color:var(--color-brand-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring lg:hidden"
        data-testid="topbar-command-palette-mobile"
        aria-label="Buscar empresa, decisor ou comando"
        aria-haspopup="dialog"
      >
        <Search aria-hidden="true" className="h-4 w-4" strokeWidth={1.5} />
      </button>

      <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2 lg:ml-auto">
        <OfflineBadge className="sm:hidden" />
        <SyncIndicator className="hidden sm:inline-flex" />

        <div className="hidden text-right leading-tight sm:block mr-2">
          <p className="text-[9px] font-sans uppercase tracking-[0.2em] text-ink-2">{dateLabel}</p>
          <p
            className="font-mono text-sm text-[color:var(--color-text-primary)] [font-variant-numeric:tabular-nums] numeric-tabular-cell"
            style={{ fontWeight: 400 }}
          >
            {timeLabel}
          </p>
        </div>

        <motion.button
          type="button"
          whileHover={reduceMotion ? undefined : { scale: 1.06, rotate: 12 }}
          whileTap={reduceMotion ? undefined : { scale: 0.94 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          onClick={() => {
            SoundFX.play('navigate');
            toggleTheme();
          }}
          className="flex h-10 w-10 sm:h-9 sm:w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[color:var(--color-border-subtle)] text-[color:var(--color-text-secondary)] motion-safe:transition-colors motion-safe:duration-[var(--dur-base)] hover:border-[color:var(--color-brand-accent)] hover:text-[color:var(--color-brand-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[color:var(--color-border-subtle)] text-[color:var(--color-text-secondary)] transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-[var(--dur-base)] hover:border-[color:var(--color-brand-accent)] hover:text-[color:var(--color-brand-accent)]"
          className="flex h-11 w-11 sm:h-9 sm:w-9 pointer-coarse:h-11 pointer-coarse:w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[color:var(--color-border-subtle)] text-[color:var(--color-text-secondary)] transition-all duration-[var(--dur-base)] hover:border-[color:var(--color-brand-accent)] hover:text-[color:var(--color-brand-accent)]"
          aria-label="Alternar tema"
          aria-pressed={theme === 'dark'}
          title={`Mudar para modo ${theme === 'dark' ? 'claro' : 'escuro'}`}
          data-testid="topbar-toggle-theme"
        >
          {theme === 'dark' ? (
            <Sun className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <Moon className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={1.5} aria-hidden="true" />
          )}
        </motion.button>

        <motion.button
          type="button"
          whileHover={reduceMotion ? undefined : { scale: 1.06 }}
          whileTap={reduceMotion ? undefined : { scale: 0.94 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          onClick={toggleSound}
          className={`hidden md:flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border motion-safe:transition-colors motion-safe:duration-[var(--dur-base)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${
          className={`hidden md:flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-[var(--dur-base)] ${
            soundEnabled
              ? 'border-[color:var(--color-brand-accent)] bg-[color:var(--color-brand-accent)]/10 text-[color:var(--color-brand-accent)]'
              : 'border-[color:var(--color-border-subtle)] text-[color:var(--color-text-secondary)] hover:border-[color:var(--color-brand-accent)] hover:text-[color:var(--color-brand-accent)]'
          }`}
          aria-pressed={soundEnabled}
          aria-label={soundEnabled ? 'Desativar sons' : 'Ativar sons'}
          data-testid="topbar-toggle-sound"
        >
          {soundEnabled ? (
            <Volume2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <VolumeX className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          )}
        </motion.button>

        <motion.button
          type="button"
          whileHover={reduceMotion ? undefined : { scale: 1.06 }}
          whileTap={reduceMotion ? undefined : { scale: 0.94 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          onClick={() => {
            SoundFX.play('navigate');
            navigate('/app/notifications');
          }}
          className="relative flex h-10 w-10 sm:h-9 sm:w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[color:var(--color-border-subtle)] text-[color:var(--color-text-secondary)] motion-safe:transition-colors motion-safe:duration-[var(--dur-base)] hover:border-[color:var(--color-brand-secondary)] hover:text-[color:var(--color-brand-secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          className="relative flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[color:var(--color-border-subtle)] text-[color:var(--color-text-secondary)] transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-[var(--dur-base)] hover:border-[color:var(--color-brand-secondary)] hover:text-[color:var(--color-brand-secondary)]"
          className="relative flex h-11 w-11 sm:h-9 sm:w-9 pointer-coarse:h-11 pointer-coarse:w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[color:var(--color-border-subtle)] text-[color:var(--color-text-secondary)] transition-all duration-[var(--dur-base)] hover:border-[color:var(--color-brand-secondary)] hover:text-[color:var(--color-brand-secondary)]"
          aria-label={unreadCount > 0 ? `Notificações — ${unreadCount} não lidas` : 'Notificações'}
          data-testid="topbar-notifications"
        >
          <Bell className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={1.5} aria-hidden="true" />
          {unreadCount > 0 && (
            <span
              className="absolute right-[6px] top-[6px] sm:right-[7px] sm:top-[7px] h-1.5 w-1.5 rounded-full motion-safe:animate-pulse"
              style={{
                background: 'var(--color-brand-secondary)',
                boxShadow: '0 0 0 3px var(--surface)',
              }}
              aria-hidden="true"
            />
          )}
        </motion.button>

        {/* Avatar é apenas identificação (role="img"), sem ação: sem
            cursor-pointer/anel de foco/hover que sugiram botão inerte. */}
        <motion.div
          role="img"
          aria-label={`Avatar de ${currentUser?.name || 'Usuário'}`}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-sans text-xs sm:text-sm font-semibold text-[color:var(--color-text-primary)] border border-[color:var(--color-brand-accent)]"
          className="flex h-8 w-8 sm:h-9 sm:w-9 pointer-coarse:min-h-11 pointer-coarse:min-w-11 shrink-0 items-center justify-center rounded-full font-sans text-xs sm:text-sm font-semibold text-[color:var(--color-text-primary)] cursor-pointer border border-[color:var(--color-brand-accent)]"
          className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center overflow-hidden rounded-full font-sans text-xs sm:text-sm font-semibold text-[color:var(--color-text-primary)] border border-[color:var(--color-brand-accent)]"
          style={{ background: 'var(--color-surface-elevated)', boxShadow: 'var(--shadow-card)' }}
          title={`${currentUser?.name || 'Usuário'}`}
          data-testid="topbar-avatar"
        >
          {avatarImage ? (
            <img
              src={avatarImage}
              alt=""
              aria-hidden="true"
              className="h-full w-full object-cover"
              onError={() => setAvatarFailed(true)}
            />
          ) : (
            userInitial
          )}
        </motion.div>

        <motion.button
          type="button"
          whileHover={reduceMotion ? undefined : { scale: 1.06 }}
          whileTap={reduceMotion ? undefined : { scale: 0.94 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          onClick={logout}
          className="hidden sm:flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[color:var(--color-border-subtle)] text-[color:var(--color-text-secondary)] motion-safe:transition-colors motion-safe:duration-[var(--dur-base)] hover:border-[color:var(--color-brand-secondary)] hover:text-[color:var(--color-brand-secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          className="hidden sm:flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[color:var(--color-border-subtle)] text-[color:var(--color-text-secondary)] transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-[var(--dur-base)] hover:border-[color:var(--color-brand-secondary)] hover:text-[color:var(--color-brand-secondary)]"
          className="hidden sm:flex h-9 w-9 pointer-coarse:min-h-11 pointer-coarse:min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[color:var(--color-border-subtle)] text-[color:var(--color-text-secondary)] transition-all duration-[var(--dur-base)] hover:border-[color:var(--color-brand-secondary)] hover:text-[color:var(--color-brand-secondary)]"
          aria-label="Sair da conta"
          title="Sair da conta"
          data-testid="topbar-logout"
        >
          <LogOut className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        </motion.button>
      </div>
    </header>
  );
}
