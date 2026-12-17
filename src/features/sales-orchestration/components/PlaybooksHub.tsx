import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  Users,
  Plus,
  ArrowUpRight,
  ShieldCheck,
  Search,
} from 'lucide-react';
import { CommandCenterHeader } from '../../../components/ui/CommandCenterHeader.js';
// Títulos violet P03 (escopo .p03-surface) — ver p03-titles.css (cascata [data-page-accent])
import '../../../styles/page-accents/p03-titles.css';
import { KpiCard } from '../../../components/ui/KpiCard.js';
import { Button } from '../../../components/ui/Button.js';
import { Badge } from '../../../components/ui/Badge.js';
import { Input } from '../../../components/ui/Input.js';
import {
  DemoBadge,
  NO_API_SUBTITLE,
  OrchestrationEmptyState,
  OrchestrationStatusBanner,
} from './DemoDataNotice.js';
import { formatMetric, useOrchestrationOverview } from './useOrchestrationOverview.js';

export function PlaybooksHub() {
  const navigate = useNavigate();
  const { data, isTemplate, noRealData, loading, error, reload } = useOrchestrationOverview();
  const playbooks = data?.playbooks ?? [];
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('Todas');

  const categories = ['Todas', 'Outbound', 'Inbound', 'Enterprise', 'Expansão'];

  const filteredPlaybooks = playbooks.filter((p) => {
    const matchesSearch =
      p.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.description.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory = selectedCategory === 'Todas' || p.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  return (
    <div className="p03-surface flex-1 flex flex-col h-full bg-[var(--bg)] text-[var(--ink)]">
      <CommandCenterHeader
        title="Playbooks Comerciais"
        icon={BookOpen}
        actions={
          <div className="flex gap-2">
            <Button
              variant="default"
              size="sm"
              disabled
              title="Em breve — criação ainda não disponível"
            >
              <Plus className="w-4 h-4 mr-2" /> Novo Playbook
            </Button>
          </div>
        }
      />

      <div className="flex-1 p-6 space-y-6 overflow-y-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-title-violet">Diretório de Playbooks</h2>
            <p className="text-sm text-[var(--ink-2)]">
              Padronização de abordagens, réguas operacionais e critérios de avanço por papel
              comercial.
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
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <KpiCard
            title="Playbooks Listados"
            value={loading || error ? '—' : String(playbooks.length)}
            icon={BookOpen}
            subtitle={isTemplate ? 'Modelos de exemplo' : 'Cadastrados na organização'}
            variant="default"
          />
          <KpiCard
            title="Aderência Operacional"
            value={formatMetric(data?.kpis.aderenciaPlaybook, '%')}
            icon={ShieldCheck}
            subtitle={NO_API_SUBTITLE}
            variant="default"
          />
          <KpiCard
            title="Tempo Médio de Rampa"
            value="Indisponível"
            icon={Clock}
            subtitle={NO_API_SUBTITLE}
            variant="default"
          />
          <KpiCard
            title="Pessoas Impactadas"
            value="Indisponível"
            icon={Users}
            subtitle={NO_API_SUBTITLE}
            variant="default"
          />
        </div>

        {/* Barra de Filtro e Busca */}
        <div className="flex flex-col sm:flex-row gap-4 items-center justify-between">
          <div className="relative w-full sm:w-80">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--ink-3)]" />
            <Input
              type="text"
              placeholder="Buscar playbook..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9"
            />
          </div>

          <div className="flex flex-wrap gap-2 w-full sm:w-auto">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                aria-pressed={selectedCategory === cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  selectedCategory === cat
                    ? 'bg-[var(--nav-c-blue)] text-white shadow-sm'
                    : 'bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)] border border-[var(--line)]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Lista de Playbooks — ledger de linhas (uma por playbook) */}
        {loading ? (
          <div className="flex flex-col gap-4 motion-safe:animate-pulse">
            <div className="h-24 bg-[var(--surface-2)] rounded-xl" />
            <div className="h-24 bg-[var(--surface-2)] rounded-xl" />
          </div>
        ) : error ? null : filteredPlaybooks.length === 0 ? (
          <OrchestrationEmptyState
            title={
              playbooks.length === 0 ? 'Nenhum playbook cadastrado' : 'Nenhum playbook encontrado'
            }
            hint={
              playbooks.length === 0
                ? 'Quando playbooks forem cadastrados na organização, eles aparecerão aqui.'
                : 'Ajuste a busca ou o filtro de categoria.'
            }
          />
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
            {filteredPlaybooks.map((pb) => (
              <li
                key={pb.id}
                className="flex flex-col gap-3 p-4 sm:p-5 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    <Badge
                      variant="default"
                      className="bg-[var(--nav-c-blue)]/10 text-[var(--nav-c-blue)]"
                    >
                      {pb.category}
                    </Badge>
                    <Badge variant="outline" className="text-xs">
                      Público: {pb.targetRole}
                    </Badge>
                    <DemoBadge show={isTemplate} />
                  </div>
                  <h3 className="text-lg font-bold text-title-violet">{pb.title}</h3>
                  <p className="text-sm mt-1 text-[var(--ink-2)]">{pb.description}</p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ink-3)] mt-3">
                    <span className="flex items-center gap-1 font-medium text-[var(--ink)]">
                      <CheckCircle2 className="w-4 h-4 text-[var(--nav-c-green)]" />
                      {pb.stagesCount} Etapas Definidas
                    </span>
                    <span>
                      Aderência:{' '}
                      <strong className="text-[var(--nav-c-blue)]">
                        {formatMetric(pb.complianceRate, '%')}
                      </strong>
                    </span>
                    <span>Atualizado: {pb.lastUpdated}</span>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                  <Badge
                    variant="default"
                    className={
                      pb.status === 'Ativo'
                        ? 'bg-[var(--nav-c-green)]/10 text-[var(--nav-c-green)]'
                        : 'bg-[var(--nav-c-gold)]/10 text-[var(--nav-c-gold)]'
                    }
                  >
                    {pb.status}
                  </Badge>
                  <div className="flex gap-2">
                    <Button variant="default" size="sm" onClick={() => navigate('/app/roteiros')}>
                      Abrir Roteiros & Checklists
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled
                      title="Em breve — detalhe do playbook ainda não disponível"
                      aria-label="Detalhe do playbook (em breve)"
                    >
                      <ArrowUpRight className="w-4 h-4" />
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
