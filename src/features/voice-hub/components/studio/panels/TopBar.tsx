import {
  Play,
  Settings,
  Share,
  Download,
  MessageSquare,
  LayoutGrid,
  Search,
  Maximize,
  Minus,
  Plus,
  Loader2,
  CheckCircle2,
  History,
} from 'lucide-react';
import type { ValidationIssue } from '../../../lib/studio/types.js';
import { ShieldAlert } from 'lucide-react';

interface TopBarProps {
  issues: ValidationIssue[];
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onFitView?: () => void;
  onSimulate?: () => void;
  onPublish?: () => void;
  onOpenVersionHistory?: () => void;
  publishState?: 'idle' | 'publishing' | 'success' | 'error';
  publishIssues?: ValidationIssue[];
}

export function TopBar({
  issues,
  onZoomIn,
  onZoomOut,
  onFitView,
  onSimulate,
  onPublish,
  onOpenVersionHistory,
  publishState = 'idle',
  publishIssues = [],
}: TopBarProps) {
  const hasErrors = issues.some((i) => i.type === 'error');
  return (
    <div className="relative h-14 bg-obsidian/80 backdrop-blur-xl border-b border-line flex items-center justify-between px-4 z-10 shrink-0">
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-3 border-r border-line pr-4">
          <div
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.currentTarget.click();
              }
            }}
            onClick={onSimulate}
            title="Simular Ligação (Test Call)"
            className="w-8 h-8 bg-iris rounded-lg flex items-center justify-center text-white cursor-pointer hover:bg-iris shadow-[0_0_15px_rgba(99,102,241,0.4)] transition-all hover:scale-105 active:scale-95 border border-iris/30"
          >
            <Play className="w-4 h-4 fill-current" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-ink leading-tight">
              Editor de fluxo de voz
            </h1>
            <p className="text-[10px] text-ink-2 font-mono">
              Validação e publicação em homologação
            </p>
          </div>
        </div>

        {/* Toolbar Left */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="p-2 rounded-lg text-ink-2 hover:text-ink hover:bg-surface transition-colors tooltip-trigger"
            title="Command Palette (Cmd+K)"
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            type="button"
            className="p-2 rounded-lg text-ink-2 hover:text-ink hover:bg-surface transition-colors tooltip-trigger"
            title="Comments"
          >
            <MessageSquare className="w-4 h-4" />
          </button>
          <button
            type="button"
            className="p-2 rounded-lg text-ink-2 hover:text-ink hover:bg-surface transition-colors tooltip-trigger"
            title="Auto Layout"
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
          <div className="w-px h-4 bg-surface mx-1"></div>
          <button
            type="button"
            onClick={onZoomOut}
            className="p-2 rounded-lg text-ink-2 hover:text-ink hover:bg-surface transition-colors tooltip-trigger"
            title="Zoom Out"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onZoomIn}
            className="p-2 rounded-lg text-ink-2 hover:text-ink hover:bg-surface transition-colors tooltip-trigger"
            title="Zoom In"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onFitView}
            className="p-2 rounded-lg text-ink-2 hover:text-ink hover:bg-surface transition-colors tooltip-trigger"
            title="Fit to Screen"
          >
            <Maximize className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-4">
        {/* Health & Issues */}
        <div className="flex items-center gap-3 mr-4 border-r border-line pr-4">
          {issues.length > 0 ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 bg-critical/10 text-critical-active rounded-md text-xs font-medium border border-critical/30 shadow-[0_0_10px_rgba(239,68,68,0.1)]">
              <ShieldAlert className="w-3.5 h-3.5" />
              {issues.filter((i) => i.type === 'error').length} Errors
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-2.5 py-1 bg-ok/10 text-ok-active rounded-md text-xs font-medium border border-ok/30 shadow-[0_0_10px_rgba(34,197,94,0.1)]">
              <ShieldAlert className="w-3.5 h-3.5" />
              Ready
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="px-3 py-1.5 rounded-lg text-ink-2 hover:text-ink hover:bg-surface text-xs font-semibold flex items-center gap-2 border border-transparent hover:border-line transition-all"
          >
            <Settings className="w-3.5 h-3.5" /> Config
          </button>
          <button
            type="button"
            className="px-3 py-1.5 rounded-lg text-ink-2 hover:text-ink hover:bg-surface text-xs font-semibold flex items-center gap-2 border border-transparent hover:border-line transition-all"
          >
            <Download className="w-3.5 h-3.5" /> Export
          </button>
          <button
            type="button"
            onClick={onOpenVersionHistory}
            title="Histórico de Publicações"
            className="px-3 py-1.5 rounded-lg text-ink-2 hover:text-ink hover:bg-surface text-xs font-semibold flex items-center gap-2 border border-transparent hover:border-line transition-all"
          >
            <History className="w-3.5 h-3.5" /> Histórico
          </button>
          <button
            type="button"
            onClick={onPublish}
            disabled={hasErrors || publishState === 'publishing'}
            title={
              hasErrors
                ? 'Corrija os erros de validação listados em "Errors & Validation" antes de publicar.'
                : 'Valida e ativa este fluxo para o Voice Runtime.'
            }
            className="px-4 py-1.5 rounded-lg bg-iris text-white text-xs font-semibold hover:bg-iris flex items-center gap-2 shadow-[0_0_15px_rgba(99,102,241,0.3)] border border-iris/30 transition-all disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-iris"
          >
            {publishState === 'publishing' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Share className="w-3.5 h-3.5" />
            )}
            Publish
          </button>
        </div>
      </div>

      {/* Publish result banner: explicit, non-silent feedback (never a fake "success"). */}
      {publishState === 'success' && (
        <div className="absolute top-16 right-4 z-20 flex items-center gap-2 px-3 py-2 bg-ok/10 border border-ok/30 text-ok-active text-xs font-semibold rounded-lg shadow-lg">
          <CheckCircle2 className="w-3.5 h-3.5" /> Fluxo publicado e ativo.
        </div>
      )}
      {publishState === 'error' && (
        <div className="absolute top-16 right-4 z-20 max-w-sm px-3 py-2 bg-critical/10 border border-critical/30 text-critical-active text-xs font-semibold rounded-lg shadow-lg space-y-1">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-3.5 h-3.5" /> Publicação bloqueada
          </div>
          {publishIssues.length > 0 ? (
            <p className="font-normal text-critical-active/90">
              {publishIssues.filter((i) => i.type === 'error').length} erro(s) impedem a ativação.
              Veja "Errors & Validation" no painel inferior.
            </p>
          ) : (
            <p className="font-normal text-critical-active/90">
              Não foi possível validar/publicar o fluxo. Tente novamente.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
