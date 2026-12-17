import { useState } from 'react';
import {
  MessageSquareText,
  Copy,
  Check,
  Phone,
  MessageSquare,
  Mail,
  Users,
  Plus,
  Sparkles,
} from 'lucide-react';
import { CommandCenterHeader } from '../../../components/ui/CommandCenterHeader.js';
// Títulos violet P03 (escopo .p03-surface) — ver p03-titles.css (cascata [data-page-accent])
import '../../../styles/page-accents/p03-titles.css';
import { KpiCard } from '../../../components/ui/KpiCard.js';
import { Button } from '../../../components/ui/Button.js';
import { Badge } from '../../../components/ui/Badge.js';
import {
  DemoBadge,
  NO_API_SUBTITLE,
  OrchestrationEmptyState,
  OrchestrationStatusBanner,
} from './DemoDataNotice.js';
import { useOrchestrationOverview } from './useOrchestrationOverview.js';

export function RoteirosHub() {
  const { data, isTemplate, noRealData, loading, error, reload } = useOrchestrationOverview();
  const roteiros = data?.roteiros ?? [];
  const [selectedCanal, setSelectedCanal] = useState<string>('Todos');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const canais = ['Todos', 'Telefone', 'WhatsApp', 'Reunião'];

  const filtered = roteiros.filter((r) => selectedCanal === 'Todos' || r.canal === selectedCanal);

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => {
      setCopiedId(null);
    }, 2000);
  };

  const getCanalIcon = (canal: string) => {
    switch (canal) {
      case 'Telefone':
        return <Phone className="w-4 h-4 text-[var(--nav-c-red)]" />;
      case 'WhatsApp':
        return <MessageSquare className="w-4 h-4 text-[var(--nav-c-green)]" />;
      case 'Reunião':
        return <Users className="w-4 h-4 text-[var(--nav-c-blue)]" />;
      default:
        return <Mail className="w-4 h-4 text-[var(--nav-c-iris)]" />;
    }
  };

  return (
    <div className="p03-surface flex-1 flex flex-col h-full bg-[var(--bg)] text-[var(--ink)]">
      <CommandCenterHeader
        title="Roteiros de Abordagem"
        icon={MessageSquareText}
        actions={
          <div className="flex gap-2">
            <Button
              variant="default"
              size="sm"
              disabled
              title="Em breve — criação ainda não disponível"
            >
              <Plus className="w-4 h-4 mr-2" /> Novo Roteiro
            </Button>
          </div>
        }
      />

      <div className="flex-1 p-6 space-y-6 overflow-y-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-title-violet">
              Biblioteca de Scripts Comerciais
            </h2>
            <p className="text-sm text-[var(--ink-2)]">
              Modelos validados com ganchos de atenção, perguntas de diagnóstico e técnicas
              comprovadas de fechamento.
            </p>
          </div>
        </div>

        <OrchestrationStatusBanner
          isTemplate={isTemplate}
          noRealData={noRealData}
          error={error}
          onRetry={reload}
        />

        {/* KPIs (P0 #693: sem números fixos — só API ou “Indisponível”) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <KpiCard
            title="Roteiros Listados"
            value={loading || error ? '—' : String(roteiros.length)}
            icon={MessageSquareText}
            subtitle={isTemplate ? 'Modelos de exemplo' : 'Cadastrados na organização'}
            variant="default"
          />
          <KpiCard
            title="Taxa de Conexão Média"
            value="Indisponível"
            icon={Sparkles}
            subtitle={NO_API_SUBTITLE}
            variant="default"
          />
          <KpiCard
            title="Variáveis Dinâmicas"
            value="Indisponível"
            icon={Check}
            subtitle={NO_API_SUBTITLE}
            variant="default"
          />
        </div>

        {/* Filtro por Canal */}
        <div className="flex gap-2">
          {canais.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={selectedCanal === c}
              onClick={() => setSelectedCanal(c)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                selectedCanal === c
                  ? 'bg-[var(--nav-c-blue)] text-white shadow-sm'
                  : 'bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)] border border-[var(--line)]'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        {/* Lista de Roteiros — ledger de coluna única com trilho de canal */}
        {loading ? (
          <div className="flex flex-col gap-4 motion-safe:animate-pulse">
            <div className="h-28 bg-[var(--surface-2)] rounded-xl" />
            <div className="h-28 bg-[var(--surface-2)] rounded-xl" />
          </div>
        ) : error ? null : filtered.length === 0 ? (
          <OrchestrationEmptyState
            title={
              roteiros.length === 0 ? 'Nenhum roteiro cadastrado' : 'Nenhum roteiro neste canal'
            }
            hint={
              roteiros.length === 0
                ? 'Ainda não há roteiros cadastrados para a organização.'
                : 'Escolha outro canal.'
            }
          />
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
            {filtered.map((rot) => (
              <li key={rot.id} className="flex gap-4 p-4 sm:p-5">
                {/* trilho de canal */}
                <div className="flex w-20 shrink-0 flex-col items-center gap-1 border-r border-line pr-4 pt-1 text-center">
                  {getCanalIcon(rot.canal)}
                  <span className="text-[10px] font-bold uppercase tracking-wider text-ink-2">
                    {rot.canal}
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    {rot.fase}
                  </Badge>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-title-violet">{rot.titulo}</h3>
                      <DemoBadge show={isTemplate} />
                    </div>
                    <Badge
                      variant="default"
                      className="bg-[var(--nav-c-green)]/10 text-[var(--nav-c-green)] text-xs"
                    >
                      {rot.taxaSucesso === null
                        ? 'Eficácia indisponível'
                        : `${rot.taxaSucesso}% eficácia`}
                    </Badge>
                  </div>
                  <div className="mt-2 p-3 rounded-lg bg-[var(--surface-2)] border border-[var(--line)] font-mono text-xs text-[var(--ink)] whitespace-pre-wrap leading-relaxed">
                    {rot.corpoTexto}
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] text-[var(--ink-3)] font-semibold uppercase">
                        Variáveis:
                      </span>
                      {rot.variaveis.map((v) => (
                        <span
                          key={v}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--line)] text-[var(--nav-c-blue)]"
                        >
                          {`{${v}}`}
                        </span>
                      ))}
                    </div>
                    <Button
                      variant={copiedId === rot.id ? 'outline' : 'default'}
                      size="sm"
                      onClick={() => handleCopy(rot.id, rot.corpoTexto)}
                      className="ml-2 shrink-0"
                    >
                      {copiedId === rot.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 mr-1 text-[var(--nav-c-green)]" /> Copiado!
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 mr-1" /> Copiar Roteiro
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
