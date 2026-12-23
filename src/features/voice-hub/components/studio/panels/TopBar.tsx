import {
  CheckCircle2,
  Download,
  History,
  LayoutGrid,
  Loader2,
  Maximize,
  MessageSquare,
  Minus,
  Play,
  Plus,
  Search,
  Settings,
  Share,
  ShieldAlert,
} from 'lucide-react';
import type { ValidationIssue } from '../../../lib/studio/types.js';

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
    <div className="relative h-14 bg-[#0B0D14]/80 backdrop-blur-xl border-b border-white/5 flex items-center justify-between px-4 z-10 shrink-0">
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-3 border-r border-white/10 pr-4">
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
            className="w-8 h-8 bg-iris/90 rounded-lg flex items-center justify-center text-white cursor-pointer hover:bg-iris shadow-[0_0_15px_rgba(99,102,241,0.4)] transition-[transform,opacity,background-color,border-color,box-shadow,color] motion-safe:hover:scale-105 motion-safe:active:scale-95 border border-indigo-500/50"
          >
            <Play className="w-4 h-4 fill-current" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-gray-100 leading-tight">
              Editor de fluxo de voz
            </h1>
            <p className="text-[10px] text-gray-500 font-mono">
              Validação e publicação em homologação
            </p>
          </div>
        </div>

        {/* Toolbar Left */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="p-2 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-white/5 transition-colors tooltip-trigger"
            title="Paleta de comandos ainda não disponível neste editor"
            aria-label="Paleta de comandos (indisponível)"
            disabled
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            type="button"
            className="p-2 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-white/5 transition-colors tooltip-trigger"
            title="Comentários ainda não disponíveis"
            aria-label="Comentários (indisponível)"
            disabled
          >
            <MessageSquare className="w-4 h-4" />
          </button>
          <button
            type="button"
            className="p-2 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-white/5 transition-colors tooltip-trigger"
            title="Organização automática ainda não disponível"
            aria-label="Organizar layout automaticamente (indisponível)"
            disabled
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
          <div className="w-px h-4 bg-white/10 mx-1"></div>
          <button
            type="button"
            onClick={onZoomOut}
            className="p-2 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-white/5 transition-colors tooltip-trigger"
            title="Zoom Out"
            aria-label="Diminuir zoom"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onZoomIn}
            className="p-2 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-white/5 transition-colors tooltip-trigger"
            title="Zoom In"
            aria-label="Aumentar zoom"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onFitView}
            className="p-2 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-white/5 transition-colors tooltip-trigger"
            title="Fit to Screen"
            aria-label="Ajustar à tela"
          >
            <Maximize className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-4">
        {/* Health & Issues */}
        <div className="flex items-center gap-3 mr-4 border-r border-white/10 pr-4">
          {issues.length > 0 ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 bg-red-500/10 text-red-400 rounded-md text-xs font-medium border border-red-500/20 shadow-[0_0_10px_rgba(239,68,68,0.1)]">
              <ShieldAlert className="w-3.5 h-3.5" />
              {issues.filter((i) => i.type === 'error').length} Errors
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-2.5 py-1 bg-green-500/10 text-green-400 rounded-md text-xs font-medium border border-green-500/20 shadow-[0_0_10px_rgba(34,197,94,0.1)]">
              <ShieldAlert className="w-3.5 h-3.5" />
              Ready
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="px-3 py-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/5 text-xs font-semibold flex items-center gap-2 border border-transparent hover:border-white/10 transition-[transform,opacity,background-color,border-color,box-shadow,color]"
            disabled
            title="Configurações do Studio ainda não disponíveis"
            className="px-3 py-1.5 rounded-lg text-gray-400 text-xs font-semibold flex items-center gap-2 border border-transparent opacity-40 cursor-not-allowed"
          >
            <Settings className="w-3.5 h-3.5" /> Config
          </button>
          <button
            type="button"
            className="px-3 py-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/5 text-xs font-semibold flex items-center gap-2 border border-transparent hover:border-white/10 transition-[transform,opacity,background-color,border-color,box-shadow,color]"
            disabled
            title="Exportação do fluxo ainda não disponível"
            className="px-3 py-1.5 rounded-lg text-gray-400 text-xs font-semibold flex items-center gap-2 border border-transparent opacity-40 cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" /> Export
          </button>
          <button
            type="button"
            onClick={onOpenVersionHistory}
            title="Histórico de Publicações"
            className="px-3 py-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/5 text-xs font-semibold flex items-center gap-2 border border-transparent hover:border-white/10 transition-[transform,opacity,background-color,border-color,box-shadow,color]"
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
            className="px-4 py-1.5 rounded-lg bg-iris/90 text-white text-xs font-semibold hover:bg-iris flex items-center gap-2 shadow-[0_0_15px_rgba(99,102,241,0.3)] border border-indigo-500/50 transition-[transform,opacity,background-color,border-color,box-shadow,color] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-iris/90"
            aria-label={
              hasErrors
                ? 'Publish — corrija os erros de validação antes de publicar'
                : undefined
            }
            className="px-4 py-1.5 rounded-lg bg-iris/90 text-white text-xs font-semibold hover:bg-iris flex items-center gap-2 shadow-[0_0_15px_rgba(99,102,241,0.3)] border border-indigo-500/50 transition-all disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-iris/90"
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
        <div className="absolute top-16 right-4 z-20 flex items-center gap-2 px-3 py-2 bg-green-500/10 border border-green-500/30 text-green-400 text-xs font-semibold rounded-lg shadow-lg">
          <CheckCircle2 className="w-3.5 h-3.5" /> Fluxo publicado e ativo.
        </div>
      )}
      {publishState === 'error' && (
        <div className="absolute top-16 right-4 z-20 max-w-sm px-3 py-2 bg-red-500/10 border border-red-500/30 text-red-300 text-xs font-semibold rounded-lg shadow-lg space-y-1">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-3.5 h-3.5" /> Publicação bloqueada
          </div>
          {publishIssues.length > 0 ? (
            <p className="font-normal text-red-300/90">
              {publishIssues.filter((i) => i.type === 'error').length} erro(s) impedem a ativação.
              Veja "Errors & Validation" no painel inferior.
            </p>
          ) : (
            <p className="font-normal text-red-300/90">
              Não foi possível validar/publicar o fluxo. Tente novamente.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
