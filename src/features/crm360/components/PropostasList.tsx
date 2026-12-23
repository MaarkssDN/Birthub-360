import { FileText, Plus, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { EmptyState } from '../../../components/feedback/EmptyState.js';
import { ErrorState } from '../../../components/feedback/ErrorState.js';
import { LoadingState } from '../../../components/feedback/LoadingState.js';
import { StaleDataIndicator } from '../../../components/feedback/StaleDataIndicator.js';
import { useAuth } from '../../../contexts/AuthContext.js';
import { hasRequiredRole } from '../../../lib/auth/authorization.js';
import { clientLogger } from '../../../lib/clientLogger.js';
import { crm360Api } from '../crm360.api.js';
import type { CrmCommercialDocument } from '../crm360.types.js';
import { PropostaDetail } from './PropostaDetail.js';
import { PropostaForm } from './PropostaForm.js';

type DocumentStatus = CrmCommercialDocument['status'];
type DocumentType = CrmCommercialDocument['type'];

const STATUS_OPTIONS: DocumentStatus[] = [
  'Rascunho',
  'Enviado',
  'Visualizado',
  'Aceito',
  'Recusado',
  'Vencido',
  'Pago',
  'Cancelado',
];
const TYPE_OPTIONS: DocumentType[] = ['Orcamento', 'Proposta', 'Fatura', 'Contrato'];

const STATUS_STYLES: Record<DocumentStatus, string> = {
  Rascunho: 'bg-surface-2 text-ink-2 border-line',
  Enviado: 'bg-info/10 text-info-active dark:text-info border-info/20',
  Visualizado: 'bg-info/10 text-info-active dark:text-info border-info/20',
  Aceito: 'bg-success/10 text-success-active dark:text-success border-success/20',
  Recusado: 'bg-danger/10 text-danger-active dark:text-danger border-danger/20',
  Vencido: 'bg-warn/10 text-warn-active dark:text-warn border-warn/20',
  Pago: 'bg-success/10 text-success-active dark:text-success border-success/20',
  Cancelado: 'bg-surface-2 text-ink-2 border-line',
};

export function PropostasList() {
  const { currentUser } = useAuth();
  // POST/PUT /documents exigem ADMIN/GESTOR/CLOSER/SDR no backend (`writeRoles`,
  // crm360.routes.ts) — antes desta correção, PropostasList/PropostaDetail/PropostaForm não
  // faziam nenhuma checagem de papel, então um VISUALIZADOR via os controles de escrita
  // normalmente e só recebia um 403 do backend ao tentar (achado real, mesmo padrão já corrigido
  // em Knowledge Base/Automations/Playbook/Document Editor).
  const canWrite =
    !!currentUser && hasRequiredRole(currentUser.role, ['ADMIN', 'GESTOR', 'CLOSER', 'SDR']);
  const [documents, setDocuments] = useState<CrmCommercialDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);

  const [inputValue, setInputValue] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<DocumentStatus | ''>('');
  const [typeFilter, setTypeFilter] = useState<DocumentType | ''>('');

  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingDocument, setEditingDocument] = useState<CrmCommercialDocument | null>(null);

  // Espera o usuário parar de digitar antes de filtrar — mesmo padrão de debounce já usado em
  // CompanyList.tsx/ContactList.tsx (a busca aqui é client-side, sem parâmetro de texto na API
  // de /api/crm/documents, mas o debounce evita recalcular o filtro a cada tecla mesmo assim).
  useEffect(() => {
    const timer = window.setTimeout(() => setSearchTerm(inputValue), 300);
    return () => window.clearTimeout(timer);
  }, [inputValue]);

  const load = () => {
    setLoading(true);
    setError(null);
    crm360Api
      .listDocuments()
      .then((docs) => {
        setDocuments(docs);
        setHasLoaded(true);
        setLastUpdatedAt(new Date());
      })
      .catch((err) => {
        clientLogger.error({ err }, 'Falha ao carregar documentos comerciais');
        setError(err instanceof Error ? err.message : 'Falha ao carregar documentos.');
      })
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return documents.filter((doc) => {
      if (statusFilter && doc.status !== statusFilter) return false;
      if (typeFilter && doc.type !== typeFilter) return false;
      if (
        term &&
        !doc.number.toLowerCase().includes(term) &&
        !doc.title.toLowerCase().includes(term)
      )
        return false;
      return true;
    });
  }, [documents, searchTerm, statusFilter, typeFilter]);

  const selectedDocument = selectedDocumentId
    ? (documents.find((d) => d.id === selectedDocumentId) ?? null)
    : null;

  const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

  if (selectedDocument) {
    return (
      <div className="flex-1 overflow-y-auto bg-bg text-ink p-6 md:p-8">
        <div className="max-w-6xl mx-auto">
          <PropostaDetail
            document={selectedDocument}
            onBack={() => setSelectedDocumentId(null)}
            onEdit={() => {
              setEditingDocument(selectedDocument);
              setIsFormOpen(true);
            }}
            onChanged={load}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-bg text-ink p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="w-full space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-surface p-6 rounded-2xl border border-line shadow-card">
          <div>
            <h1 className="text-2xl font-black text-ink flex items-center gap-3 tracking-tight font-[family-name:var(--font-brand-display)]">
              <FileText className="w-6 h-6 text-brand" />
              Propostas & Documentos
              <span className="text-xs bg-brand/10 text-brand border border-brand/20 px-3 py-1 rounded-full font-bold">
                {documents.length}
              </span>
            </h1>
            <p className="text-ink-2 text-sm mt-1 font-[family-name:var(--font-brand-sans)]">
              Orçamentos, propostas, faturas e contratos — com versionamento e assinatura
              eletrônica.
            </p>
          </div>
          {canWrite && (
            <button
              type="button"
              onClick={() => {
                setEditingDocument(null);
                setIsFormOpen(true);
              }}
              className="flex items-center gap-2 bg-brand hover:bg-brand/90 text-on-brand px-5 py-2.5 rounded-xl font-bold transition-colors shadow-card hover:shadow-card-hover active:scale-95 cursor-pointer"
            >
              <Plus className="w-5 h-5" />
              Novo Documento
            </button>
          )}
        </div>

        <div className="bg-surface p-4 rounded-2xl border border-line shadow-lg flex flex-col sm:flex-row gap-3 items-center">
          <div className="relative flex-1 w-full">
            <Search className="w-5 h-5 absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-2" />
            <input
              type="text"
              placeholder="Buscar por número ou título..."
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              className="w-full pl-11 pr-4 py-2.5 bg-surface-2 border border-line text-ink placeholder-ink-2 rounded-xl focus:ring-2 focus:ring-brand/30 focus:border-brand transition-colors outline-none text-sm"
            />
          </div>
          <select
            aria-label="Filtrar por tipo de documento"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as DocumentType | '')}
            className="w-full sm:w-auto px-3 py-2.5 bg-surface-2 border border-line text-ink rounded-xl text-sm outline-none focus:ring-2 focus:ring-brand/30"
          >
            <option value="">Todos os tipos</option>
            {TYPE_OPTIONS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrar por status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as DocumentStatus | '')}
            className="w-full sm:w-auto px-3 py-2.5 bg-surface-2 border border-line text-ink rounded-xl text-sm outline-none focus:ring-2 focus:ring-brand/30"
          >
            <option value="">Todos os status</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        {/* Estados canônicos: erro sem carga anterior é alert com retry; erro com
            documentos exibidos é stale; refetch não apaga a lista. */}
        {error && hasLoaded && (
          <StaleDataIndicator
            message={`Não foi possível atualizar — exibindo os documentos anteriores. ${error}`}
            lastUpdated={lastUpdatedAt ?? undefined}
            onRefresh={load}
            isRefreshing={loading}
          />
        )}
        {loading && !hasLoaded && !error ? (
          <div className="bg-surface rounded-3xl border border-line p-8">
            <LoadingState variant="skeleton" label="Carregando documentos comerciais…" />
          </div>
        ) : error && !hasLoaded ? (
          <ErrorState
            title="Não foi possível carregar os documentos"
            message={error}
            onRetry={load}
          />
        ) : hasLoaded && filtered.length === 0 ? (
          <div className="bg-surface border border-line rounded-3xl p-8">
            {documents.length === 0 ? (
              <EmptyState
                title="Nenhum documento comercial ainda"
                description="Crie um orçamento, proposta, fatura ou contrato para começar."
                actionLabel={canWrite ? 'Criar meu primeiro documento' : undefined}
                onAction={
                  canWrite
                    ? () => {
                        setEditingDocument(null);
                        setIsFormOpen(true);
                      }
                    : undefined
                }
                icon={<FileText className="h-5 w-5" strokeWidth={1.5} />}
              />
            ) : (
              <EmptyState
                title="Nenhum documento encontrado"
                description="Ajuste os filtros ou o termo de busca."
                icon={<Search className="h-5 w-5" strokeWidth={1.5} />}
              />
            )}
          </div>
        ) : !hasLoaded ? null : (
          <div
            className={`bg-surface rounded-3xl border border-line overflow-hidden transition-opacity ${loading ? 'opacity-60' : ''}`}
            aria-busy={loading || undefined}
          >
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-2 text-ink-2 text-xs uppercase tracking-wide">
                  <tr>
                    <th className="text-left p-4 font-bold">Número</th>
                    <th className="text-left p-4 font-bold">Título</th>
                    <th className="text-left p-4 font-bold">Tipo</th>
                    <th className="text-left p-4 font-bold">Vinculado</th>
                    <th className="text-left p-4 font-bold">Status</th>
                    <th className="text-right p-4 font-bold">Total</th>
                    <th className="text-right p-4 font-bold">Emitido em</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((doc) => (
                    // Linha de <table> real — não pode virar <button type="button"> (elemento de bloco inválido
                    // como filho de <tbody>, quebraria a semântica/estrutura da tabela).
                    // biome-ignore lint/a11y/useSemanticElements: ver comentário acima
                    <tr
                      key={doc.id}
                      className="border-t border-line hover:bg-surface-2/60 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-inset"
                      tabIndex={0}
                      role="button"
                      aria-label={`Ver detalhes de ${doc.title || doc.number}`}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedDocumentId(doc.id);
                        }
                      }}
                      onClick={() => setSelectedDocumentId(doc.id)}
                    >
                      <td className="p-4 font-semibold text-ink">{doc.number}</td>
                      <td className="p-4 text-ink max-w-xs truncate">{doc.title}</td>
                      <td className="p-4 text-ink-2">{doc.type}</td>
                      <td className="p-4 text-ink-2">
                        {doc.company?.tradeName || doc.lead?.title || '—'}
                      </td>
                      <td className="p-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${STATUS_STYLES[doc.status]}`}
                        >
                          {doc.status}
                        </span>
                      </td>
                      <td className="p-4 text-right font-bold text-ink">
                        {money.format(doc.total)}
                      </td>
                      <td className="p-4 text-right text-ink-2">
                        {new Date(doc.issueDate).toLocaleDateString('pt-BR')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {isFormOpen && (
        <PropostaForm
          document={editingDocument}
          onClose={() => setIsFormOpen(false)}
          onSave={() => {
            setIsFormOpen(false);
            load();
          }}
        />
      )}
    </div>
  );
}
