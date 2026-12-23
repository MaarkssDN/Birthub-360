import {
  Building,
  Building2,
  Edit,
  ExternalLink,
  LayoutGrid,
  LayoutList,
  Loader2,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Trash,
  Wrench,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useConfirmDialog } from '../../../components/ui/ConfirmDialog.js';
import { ContextualTip } from '../../../components/ui/ContextualTip.js';
import { EmptyState } from '../../../components/feedback/EmptyState.js';
import { ErrorState } from '../../../components/feedback/ErrorState.js';
import { LoadingState } from '../../../components/feedback/LoadingState.js';
import { StaleDataIndicator } from '../../../components/feedback/StaleDataIndicator.js';
import { PageTitleCard } from '../../../components/ui/PageTitleCard.js';
import { Pagination } from '../../../components/ui/Pagination.js';
import { type TechToolInfo, TechToolLogo } from '../../../components/ui/TechToolLogo.js';
import { ToolTechPopover } from '../../../components/ui/ToolTechPopover.js';
import { type ColumnDef, VirtualTable } from '../../../components/ui/VirtualTable.js';
import { useCompanies } from '../../../hooks/useDatabase.js';
import { clientLogger } from '../../../lib/clientLogger.js';
import { formatCnpj } from '../../../lib/cnpj.js';
import { companiesDB } from '../../../lib/db.js';
import {
  ENRICHMENT_PROCESSING_MESSAGE,
  isEnrichmentProcessing,
} from '../../../lib/enrichmentResponse.js';
import type { PaletteIntent } from '../../../lib/paletteIntent.js';
import { toast } from '../../../lib/toast.js';
import type { Company } from '../../../types/index.js';
import { CompanyDetail } from './CompanyDetail.js';
import { CompanyForm } from './CompanyForm.js';

export function CompanyList() {
  const [inputValue, setInputValue] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const location = useLocation();
  const navigate = useNavigate();
  const { confirm, dialog } = useConfirmDialog();

  // Se o Command Palette navegou aqui com um termo de busca, aplica antes do primeiro fetch.
  // Limpa o state em seguida (replace) pra um F5 nesta tela não reaplicar a mesma busca.
  useEffect(() => {
    const intent = location.state as PaletteIntent | null;
    if (intent?.type === 'prefill-search') {
      setInputValue(intent.value);
      setSearchTerm(intent.value);
      navigate(location.pathname, { replace: true, state: null });
    } else if (intent?.type === 'open-create') {
      setIsFormOpen(true);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [navigate, location.state, location.pathname]);

  // Espera o usuário parar de digitar antes de disparar a busca no servidor — evita uma
  // requisição por tecla (mesmo padrão de debounce já usado em CommandPalette.tsx:82-108).
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchTerm(inputValue);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [inputValue]);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [selectedCompany, setSelectedCompany] = useState<Company | null>(null);
  const [searchParams] = useSearchParams();
  // Deep link (push/notificação): ?company=<id> abre o detalhe direto, mesmo
  // fora da página atual da lista (CompanyDetail busca por id, escopado ao tenant).
  const [detailCompanyId, setDetailCompanyId] = useState<string | null>(() =>
    searchParams.get('company'),
  );
  const [viewMode, setViewMode] = useState<'list' | 'detail'>('list');
  const [layoutMode, setLayoutMode] = useState<'table' | 'grid'>('grid');
  const [enrichingId, setEnrichingId] = useState<string | null>(null);
  const [activeToolPopover, setActiveToolPopover] = useState<TechToolInfo | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isBulkProcessing, setIsBulkProcessing] = useState(false);
  const [pageSize, setPageSize] = useState(20);

  const { companies, meta, loading, error, refetch, deleteCompany } = useCompanies({
    page,
    limit: pageSize,
    search: searchTerm || undefined,
  });

  const handlePageSizeChange = (newSize: number) => {
    setPageSize(newSize);
    setPage(1);
  };

  const totalPages = meta?.totalPages ?? 1;
  // meta só existe após a primeira carga bem-sucedida (useFetch mantém data no erro):
  // distingue erro/vazio iniciais de refetch com carteira já exibida (stale).
  const hasLoaded = meta !== undefined;
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  useEffect(() => {
    if (meta !== undefined && !loading && !error) setLastUpdatedAt(new Date());
  }, [meta, loading, error]);

  const handleDelete = async (id: string) => {
    if (
      !(await confirm({
        title: 'Excluir empresa',
        description: 'Tem certeza que deseja excluir esta empresa?',
        confirmLabel: 'Excluir',
        variant: 'danger',
      }))
    )
      return;
    try {
      await deleteCompany(id);
      toast.success('Empresa excluída.');
    } catch (error: any) {
      clientLogger.error({ err: error }, 'Error deleting company');
      toast.error(error instanceof Error ? error.message : 'Falha ao excluir a empresa.');
    }
  };

  const handleSave = () => {
    setIsFormOpen(false);
    refetch();
  };

  const handleEnrich = async (id: string) => {
    setEnrichingId(id);
    try {
      const result = await companiesDB.enrich(id);
      await refetch();
      if (isEnrichmentProcessing(result)) {
        toast.info(ENRICHMENT_PROCESSING_MESSAGE);
      } else {
        toast.success('Empresa enriquecida com sucesso.');
      }
    } catch (error: any) {
      clientLogger.error({ err: error }, 'Error enriching company');
      toast.error(error instanceof Error ? error.message : 'Falha ao enriquecer a empresa.');
    } finally {
      setEnrichingId(null);
    }
  };

  const toggleSelection = (id: string) => {
    const newSet = new Set(selectedIds);
    if (newSet.has(id)) newSet.delete(id);
    else newSet.add(id);
    setSelectedIds(newSet);
  };

  const toggleAll = () => {
    if (selectedIds.size === companies.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(companies.map((c) => c.id)));
    }
  };

  const handleBulkEnrich = async () => {
    if (selectedIds.size === 0) return;
    setIsBulkProcessing(true);
    const targets = companies.filter((c) => selectedIds.has(c.id));
    let succeeded = 0;
    let processing = 0;
    let skipped = 0;
    let failed = 0;
    try {
      for (const company of targets) {
        if (!company.cnpj) {
          skipped += 1;
          continue;
        }
        try {
          const result = await companiesDB.enrich(company.id);
          // 202 {status:'processing'}: o enriquecimento continua no servidor, os dados ainda não
          // mudaram — não conta como "enriquecida".
          if (isEnrichmentProcessing(result)) processing += 1;
          else succeeded += 1;
        } catch (error: any) {
          clientLogger.error({ err: error }, `Error enriching company ${company.id}`);
          failed += 1;
        }
      }
      await refetch();
      const parts = [`${succeeded} enriquecida${succeeded === 1 ? '' : 's'}`];
      if (processing > 0) parts.push(`${processing} em andamento (atualiza em instantes)`);
      if (failed > 0) parts.push(`${failed} falhou/falharam`);
      if (skipped > 0) parts.push(`${skipped} sem CNPJ (ignorada${skipped === 1 ? '' : 's'})`);
      const message = `${parts.join(', ')}.`;
      // alert() nativo trocado pelo sistema de toast já usado no restante deste arquivo
      // (ex.: handleDelete) — bloqueante, sem estilo e inacessível em mobile/Capacitor.
      if (failed > 0) toast.error(message);
      else toast.success(message);
    } finally {
      setIsBulkProcessing(false);
      setSelectedIds(new Set());
    }
  };

  const columns: ColumnDef<Company>[] = [
    {
      key: 'checkbox',
      header: (
        <input
          type="checkbox"
          aria-label="Selecionar todas as empresas desta página"
          className="w-4 h-4 rounded border-line bg-surface-2 accent-brand focus:ring-2 focus:ring-brand cursor-pointer"
          checked={companies.length > 0 && selectedIds.size === companies.length}
          onChange={toggleAll}
        />
      ),
      width: 48,
      render: (company) => (
        <input
          type="checkbox"
          aria-label={`Selecionar ${company.tradeName || company.legalName}`}
          className="w-4 h-4 rounded border-line bg-surface-2 accent-brand focus:ring-2 focus:ring-brand cursor-pointer"
          checked={selectedIds.has(company.id)}
          onChange={() => toggleSelection(company.id)}
        />
      ),
    },
    {
      key: 'empresa',
      header: 'Empresa',
      width: '25%',
      render: (company) => {
        const companyLabel = company.tradeName || company.legalName;
        return (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedCompany(company);
                setViewMode('detail');
              }}
              aria-label={`Abrir perfil de ${companyLabel}`}
              className="w-10 h-10 rounded-xl bg-[var(--color-heading-blue)]/5 border border-[var(--color-heading-blue)]/30 flex items-center justify-center text-[var(--color-heading-blue)] shrink-0 font-bold overflow-hidden cursor-pointer"
            >
              {company.logoUrl ? (
                <img
                  src={company.logoUrl}
                  alt=""
                  width={40}
                  height={40}
                  className="w-full h-full object-contain p-1"
                />
              ) : (
                <Building2 className="w-5 h-5" />
              )}
            </button>
            <div>
              <button
                type="button"
                onClick={() => {
                  setSelectedCompany(company);
                  setViewMode('detail');
                }}
                aria-label={`Abrir perfil de ${companyLabel}`}
                className="font-bold text-ink hover:text-[var(--color-heading-blue)] transition-colors text-left cursor-pointer"
              >
                {companyLabel}
              </button>
              <p className="text-xs text-ink-2 font-mono">
                {company.cnpj ? formatCnpj(company.cnpj) : 'Sem CNPJ'}
              </p>
            </div>
          </div>
        );
      },
    },
    {
      key: 'ferramentas',
      header: 'Ferramentas Mapeadas',
      width: '20%',
      render: (company) => {
        const techStack = company.technologies ?? [];
        return (
          <div className="flex flex-wrap gap-1">
            {techStack.length > 0 ? (
              <>
                {techStack.slice(0, 3).map((tech, idx) => (
                  <TechToolLogo
                    key={idx}
                    techName={tech}
                    size="sm"
                    onClick={(info) => setActiveToolPopover(info)}
                  />
                ))}
                {techStack.length > 3 && (
                  <span className="text-[10px] text-ink/70 dark:text-ink-2 px-1.5 py-0.5 rounded bg-surface-2 border border-line">
                    +{techStack.length - 3}
                  </span>
                )}
              </>
            ) : (
              <span className="text-[10px] text-amber-300 px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/30">
                Sem detecção real
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'segmento',
      header: <span className="hidden md:inline">Segmento</span>,
      width: '15%',
      render: (company) => (
        <div className="hidden md:block text-sm text-ink-2">{company.segment || '-'}</div>
      ),
    },
    {
      key: 'localizacao',
      header: <span className="hidden lg:inline">Localização</span>,
      width: '15%',
      render: (company) => (
        <div className="hidden lg:block text-sm text-ink-2">
          {company.city ? `${company.city}, ${company.state}` : '-'}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: 100,
      render: (company) => (
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border ${
            company.status === 'Ativo'
              ? 'bg-success/10 text-emerald-700 dark:text-success border-success/20'
              : 'bg-surface-2 text-ink/70 dark:text-ink-2 border-line'
          }`}
        >
          {company.status}
        </span>
      ),
    },
    {
      key: 'acoes',
      header: 'Ações',
      align: 'right',
      width: 120,
      render: (company) => {
        const companyLabel = company.tradeName || company.legalName;
        return (
          <div className="flex items-center justify-end gap-1 opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={() => handleEnrich(company.id)}
              disabled={enrichingId === company.id}
              className="p-2 text-ink-2 hover:text-amber-400 hover:bg-amber-500/10 rounded-lg transition-colors"
              title="✨ Enriquecer"
              aria-label={`Enriquecer ${companyLabel} com IA`}
            >
              {enrichingId === company.id ? (
                <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedCompany(company);
                setIsFormOpen(true);
              }}
              className="p-2 text-ink-2 hover:text-[var(--color-heading-blue)] hover:bg-[var(--color-heading-blue)]/10 rounded-lg transition-colors"
              title="Editar"
              aria-label={`Editar ${companyLabel}`}
            >
              <Edit className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleDelete(company.id)}
              className="p-2 text-ink-2 hover:text-danger-active dark:hover:text-danger hover:bg-danger/10 rounded-lg transition-colors"
              title="Excluir"
              aria-label={`Excluir ${companyLabel}`}
            >
              <Trash className="w-4 h-4" />
            </button>
          </div>
        );
      },
    },
  ];

  const detailId = viewMode === 'detail' && selectedCompany ? selectedCompany.id : detailCompanyId;
  if (detailId) {
    return (
      <CompanyDetail
        companyId={detailId}
        onBack={() => {
          setViewMode('list');
          setSelectedCompany(null);
          setDetailCompanyId(null);
        }}
      />
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-bg text-ink p-4 sm:p-6 lg:p-8 space-y-6">
      {/* Popover de Tecnologia */}
      <ToolTechPopover
        info={activeToolPopover}
        onClose={() => setActiveToolPopover(null)}
        onFilterByTool={(tool) => {
          setSearchTerm(tool);
          setPage(1);
        }}
      />

      <div className="w-full space-y-6">
        {/* Banner de Dica Contextual */}
        <ContextualTip
          id="tip-companies-tech"
          title="Prospecção Baseada em Tecnologias (Firmographics)"
          description="Clique em qualquer logo de ferramenta nas empresas para ver detalhes do software ou filtrar todas as contas que utilizam a mesma tecnologia. Ideal para abordagens altamente personalizadas do SDR!"
          actionLabel="Ver Dicas Avançadas"
          onAction={() =>
            toast.info(
              'Dica Atlas: Empresas que utilizam React + AWS costumam ter maior maturidade digital e budget elevado para conectividade e GR.',
            )
          }
        />

        {/* Top Header */}
        <PageTitleCard
          title="Empresas & Carteira"
          subtitle="Gerencie prospects com visibilidade total do ecossistema de software e inteligência"
          icon={<Building2 className="h-5 w-5" />}
          badge={
            <span className="text-xs bg-brand/10 text-brand-ink dark:text-brand border border-brand/20 px-3 py-1 rounded-full font-bold">
              {companies.length} Mapeadas
            </span>
          }
          accent="brand"
          actions={
            <>
              {/* Layout Mode Toggle */}
              <div className="bg-surface-2 p-1 rounded-xl border border-line flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setLayoutMode('grid')}
                  className={`p-2 rounded-lg transition-colors flex items-center gap-1 text-xs font-semibold ${layoutMode === 'grid' ? 'bg-brand text-on-brand shadow-sm' : 'text-ink-2 hover:text-ink'}`}
                  title="Visão em Cards com Logos de Ferramentas"
                  aria-label="Visão em Cards com Logos de Ferramentas"
                >
                  <LayoutGrid className="w-4 h-4" />
                  <span className="hidden sm:inline">Cards</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode('table')}
                  className={`p-2 rounded-lg transition-colors flex items-center gap-1 text-xs font-semibold ${layoutMode === 'table' ? 'bg-brand text-on-brand shadow-sm' : 'text-ink-2 hover:text-ink'}`}
                  title="Visão em Tabela Compacta"
                  aria-label="Visão em Tabela Compacta"
                >
                  <LayoutList className="w-4 h-4" />
                  <span className="hidden sm:inline">Tabela</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setSelectedCompany(null);
                  setIsFormOpen(true);
                }}
                className="flex items-center gap-2 bg-brand hover:bg-brand/90 text-on-brand px-5 py-2.5 rounded-xl font-bold transition-colors shadow-card hover:shadow-card-hover active:scale-95 cursor-pointer"
              >
                <Plus className="w-5 h-5" />
                Nova Empresa
              </button>
            </>
          }
        />

        {/* Search & Filter Bar */}
        <div className="bg-surface p-4 rounded-2xl border border-line shadow-lg flex flex-col sm:flex-row gap-4 items-center justify-between">
          <div className="relative flex-1 w-full">
            <Search className="w-5 h-5 absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-2" />
            <input
              type="text"
              placeholder="🔎 Buscar por nome, CNPJ, ferramenta (ex: AWS, React, SAP), cidade..."
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              className="w-full pl-11 pr-4 py-2.5 bg-surface-2 border border-line text-ink placeholder-ink-2 rounded-xl focus:ring-2 focus:ring-brand/30 focus:border-brand transition-colors outline-none text-sm"
            />
          </div>
          {inputValue && (
            <button
              type="button"
              onClick={() => {
                setInputValue('');
                setSearchTerm('');
                setPage(1);
              }}
              className="text-xs text-ink/70 dark:text-ink-2 hover:text-ink px-3 py-1.5 bg-surface-2 rounded-xl transition-colors shrink-0"
            >
              Limpar busca
            </button>
          )}
        </div>

        {/* CONTENT AREA: Cards Grid vs Table View — estados canônicos: erro sem
            carga anterior é alert; erro com carteira exibida é stale; busca/página
            não apaga a lista (aria-busy). */}
        {error && hasLoaded && (
          <StaleDataIndicator
            message={`Não foi possível atualizar — exibindo a carteira anterior. ${error}`}
            lastUpdated={lastUpdatedAt ?? undefined}
            onRefresh={() => void refetch()}
            isRefreshing={loading}
          />
        )}
        {loading && !hasLoaded && !error ? (
          <div className="bg-surface rounded-3xl border border-line p-8">
            <LoadingState
              variant="skeleton"
              label="Carregando carteira de empresas e logos de ferramentas…"
            />
          </div>
        ) : error && !hasLoaded ? (
          <ErrorState
            title="Não foi possível carregar as empresas"
            message={error}
            onRetry={() => void refetch()}
          />
        ) : hasLoaded && companies.length === 0 ? (
          <div className="bg-surface border border-line rounded-3xl p-8">
            {/* Base vazia e busca sem resultado são estados diferentes — texto e ação
                            precisam dizer qual é qual, em vez de uma mensagem genérica única. */}
            {searchTerm ? (
              <EmptyState
                title="Nenhuma empresa encontrada para esta busca"
                description={`Não encontramos empresas correspondentes a "${searchTerm}". Tente outro termo ou limpe a busca.`}
                actionLabel="Limpar busca"
                onAction={() => setSearchTerm('')}
                icon={<Search className="h-5 w-5" strokeWidth={1.5} />}
              />
            ) : (
              <EmptyState
                title="Nenhuma empresa cadastrada"
                description="Comece cadastrando a primeira empresa da sua carteira."
                actionLabel="Cadastrar Nova Empresa"
                onAction={() => {
                  setSelectedCompany(null);
                  setIsFormOpen(true);
                }}
                icon={<Building className="h-5 w-5" strokeWidth={1.5} />}
              />
            )}
          </div>
        ) : !hasLoaded ? null : layoutMode === 'grid' ? (
          /* CARDS GRID VIEW */
          <div
            className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 transition-opacity ${loading ? 'opacity-60' : ''}`}
            aria-busy={loading || undefined}
          >
            {companies.map((company) => {
              const techStack = company.technologies ?? [];
              const companyLabel = company.tradeName || company.legalName;

              return (
                <div
                  key={company.id}
                  className={`bg-surface hover:bg-surface-2 border border-line hover:border-[var(--color-heading-blue)]/40 rounded-[var(--radius-card)] p-6 transition-colors duration-300 transform hover:-translate-y-1 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-elevated)] flex flex-col justify-between group relative overflow-hidden ${selectedIds.has(company.id) ? 'ring-2 ring-[var(--color-heading-blue)] bg-[var(--color-heading-blue)]/5' : ''}`}
                >
                  {/* Top card info */}
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          aria-label={`Selecionar ${companyLabel}`}
                          className="w-4 h-4 rounded border-line bg-surface-2 accent-brand focus:ring-2 focus:ring-brand cursor-pointer"
                          checked={selectedIds.has(company.id)}
                          onChange={() => toggleSelection(company.id)}
                        />
                        {/* Avatar: controle real (não <div onClick>) — mesmo destino do título, sem controle interativo aninhado dentro dele. */}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCompany(company);
                            setViewMode('detail');
                          }}
                          aria-label={`Abrir perfil de ${companyLabel}`}
                          className="w-12 h-12 rounded-2xl bg-[var(--color-heading-blue)]/5 border border-[var(--color-heading-blue)]/30 flex items-center justify-center text-[var(--color-heading-blue)] shrink-0 group-hover:scale-105 transition-transform overflow-hidden cursor-pointer"
                        >
                          {company.logoUrl ? (
                            <img
                              src={company.logoUrl}
                              alt=""
                              width={48}
                              height={48}
                              className="w-full h-full object-contain p-1"
                            />
                          ) : (
                            <Building2 className="w-6 h-6" />
                          )}
                        </button>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                          company.status === 'Ativo'
                            ? 'bg-success/10 text-emerald-700 dark:text-success border-success/20'
                            : 'bg-surface-2 text-ink/70 dark:text-ink-2 border-line'
                        }`}
                      >
                        {/* Indicador estático — status é campo persistido, não presença em tempo real; o
                                                    pulso infinito (`animate-ping`) não comunicava nenhum estado a mais que o texto
                                                    "Ativo" ao lado já comunica. Cor do texto em light mode é mais escura que o token
                                                    --color-success puro (#10b981) porque esse tom falha contraste em fundo claro
                                                    (~2.5:1); dark mode usa o token normal, que já passa. */}
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${company.status === 'Ativo' ? 'bg-emerald-700 dark:bg-success' : 'bg-ink-2'}`}
                        />
                        {company.status}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-lg font-bold line-clamp-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCompany(company);
                            setViewMode('detail');
                          }}
                          aria-label={`Abrir perfil de ${companyLabel}`}
                          className="text-ink group-hover:text-brand hover:text-brand transition-colors text-left cursor-pointer"
                        >
                          {companyLabel}
                        </button>
                      </h3>
                      <p className="text-xs text-ink-2 font-mono mt-0.5">
                        {company.cnpj ? formatCnpj(company.cnpj) : 'CNPJ Não informado'}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs text-ink-2">
                      {company.segment && (
                        <span className="bg-surface-2 px-2.5 py-1 rounded-lg border border-line flex items-center gap-1 text-ink/70 dark:text-ink-2">
                          <Building className="w-3.5 h-3.5 text-ink/70 dark:text-ink-2" />
                          {company.segment}
                        </span>
                      )}
                      {(company.city || company.state) && (
                        <span className="bg-surface-2 px-2.5 py-1 rounded-lg border border-line flex items-center gap-1 text-ink/70 dark:text-ink-2">
                          <MapPin className="w-3.5 h-3.5 text-ink/70 dark:text-ink-2" />
                          {company.city}
                          {company.state ? `, ${company.state}` : ''}
                        </span>
                      )}
                    </div>

                    {/* LOGOS DAS FERRAMENTAS DA EMPRESA */}
                    <div className="pt-3 border-t border-line space-y-2">
                      <p className="text-[11px] uppercase tracking-wider font-extrabold text-ink-2 flex items-center gap-1">
                        <Wrench className="w-3 h-3 text-ink-2" />
                        Ferramentas & Tech Stack
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {techStack.length > 0 ? (
                          <>
                            {techStack.slice(0, 5).map((tech, idx) => (
                              <TechToolLogo
                                key={idx}
                                techName={tech}
                                size="sm"
                                onClick={(info) => setActiveToolPopover(info)}
                              />
                            ))}
                            {techStack.length > 5 && (
                              <span className="text-[11px] text-ink/70 dark:text-ink-2 px-2 py-0.5 rounded-lg bg-surface-2 border border-line flex items-center">
                                +{techStack.length - 5}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-[11px] text-amber-300 px-2 py-0.5 rounded-lg bg-amber-500/10 border border-amber-500/30">
                            Sem detecção real
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Action Footer */}
                  <div className="mt-5 pt-3 border-t border-line flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCompany(company);
                        setViewMode('detail');
                      }}
                      className="text-xs font-bold text-brand-ink dark:text-brand hover:opacity-80 flex items-center gap-1 transition-colors"
                    >
                      Ver Perfil Completo
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleEnrich(company.id)}
                        disabled={enrichingId === company.id}
                        className="p-2 text-ink-2 hover:text-amber-400 hover:bg-amber-500/10 rounded-xl transition-colors"
                        title="✨ Enriquecer com IA"
                        aria-label={`Enriquecer ${companyLabel} com IA`}
                      >
                        {enrichingId === company.id ? (
                          <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                        ) : (
                          <Sparkles className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCompany(company);
                          setIsFormOpen(true);
                        }}
                        className="p-2 text-ink-2 hover:text-[var(--color-heading-blue)] hover:bg-[var(--color-heading-blue)]/10 rounded-xl transition-colors"
                        title="Editar"
                        aria-label={`Editar ${companyLabel}`}
                      >
                        <Edit className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(company.id)}
                        className="p-2 text-ink-2 hover:text-danger-active dark:hover:text-danger hover:bg-danger/10 rounded-xl transition-colors"
                        title="Excluir"
                        aria-label={`Excluir ${companyLabel}`}
                      >
                        <Trash className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* TABLE VIEW */
          <div className="bg-surface rounded-3xl border border-line overflow-hidden shadow-xl h-[600px] flex flex-col">
            <VirtualTable
              data={companies}
              columns={columns}
              getRowKey={(row) => row.id}
              rowHeight={80}
            />
          </div>
        )}

        <Pagination
          page={page}
          totalPages={totalPages}
          onPageChange={setPage}
          totalItems={meta?.total}
          itemLabel="empresas"
          pageSize={pageSize}
          onPageSizeChange={handlePageSizeChange}
          loading={loading}
        />
      </div>

      {isFormOpen && (
        <CompanyForm
          company={selectedCompany}
          onClose={() => {
            setIsFormOpen(false);
            setSelectedCompany(null);
          }}
          onSave={handleSave}
        />
      )}

      {/* Floating Bulk Actions Toolbar */}
      {selectedIds.size > 0 && (
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 bg-surface border border-brand/40 text-ink px-6 py-4 rounded-full shadow-2xl flex items-center gap-6 z-50 animate-in slide-in-from-bottom-5 duration-300 backdrop-blur-xl">
          <div className="flex items-center gap-2">
            <span className="bg-brand-active text-on-brand w-6 h-6 rounded-full flex items-center justify-center text-xs font-extrabold">
              {selectedIds.size}
            </span>
            <span className="text-sm font-bold">empresas selecionadas</span>
          </div>
          <div className="w-px h-6 bg-line"></div>
          <div className="flex items-center gap-3">
            {/* Mesma cor (âmbar) do enriquecimento individual — antes era roxo aqui, uma
                            segunda cor pra exatamente a mesma ação. text-amber-700/dark:text-amber-400
                            (não amber-400 sozinho) porque o botão tem texto visível permanente, não só
                            ícone em hover — amber-400 puro falha contraste em fundo claro (~1.7:1). */}
            <button
              type="button"
              onClick={handleBulkEnrich}
              disabled={isBulkProcessing}
              className="flex items-center gap-2 px-4 py-2 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-700 dark:text-amber-400 rounded-full text-xs font-bold transition-colors"
            >
              {isBulkProcessing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              Enriquecer com IA
            </button>
          </div>
        </div>
      )}

      {dialog}
    </div>
  );
}
