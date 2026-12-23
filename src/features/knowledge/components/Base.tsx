// Títulos iris/violet/gold/teal P06 (escopo .p06-surface) — ver p06-titles.css (cascata [data-page-accent])
import '../../intelligence/components/p06-titles.css';
import {
  AlertTriangle,
  ArrowUpDown,
  Database,
  FileQuestion,
  FileText,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorState } from '../../../components/feedback/ErrorState.js';
import { LoadingState } from '../../../components/feedback/LoadingState.js';
import { StaleDataIndicator } from '../../../components/feedback/StaleDataIndicator.js';
import { Button } from '../../../components/ui/Button.js';
import { Card } from '../../../components/ui/Card.js';
import { useConfirmDialog } from '../../../components/ui/ConfirmDialog.js';
import { PageTitleCard } from '../../../components/ui/PageTitleCard.js';
import { useAuth } from '../../../contexts/AuthContext.js';
import { useBrandAccent } from '../../../hooks/useBrandAccent.js';
import { hasRequiredRole } from '../../../lib/auth/authorization.js';
import { toast } from '../../../lib/toast.js';
import {
  ACCEPTED_EXTENSIONS,
  fileToBase64,
  type KnowledgeDocumentSummary,
  type KnowledgeSearchResponse,
  knowledgeApi,
} from '../knowledge.api.js';
import { EditorIA } from './EditorIA.js';

/** Realça no trecho os termos que o usuário digitou, para ele achar o ponto sem reler tudo. */
function Highlighted({ text, query }: { text: string; query: string }) {
  const terms = useMemo(
    () =>
      query
        .split(/\s+/)
        .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, ''))
        .filter((t) => t.length > 2),
    [query],
  );

  if (terms.length === 0) return <>{text}</>;

  const parts = text.split(new RegExp(`(${terms.join('|')})`, 'gi'));
  const lowered = terms.map((t) => t.toLowerCase());

  return (
    <>
      {parts.map((part, i) =>
        lowered.includes(part.toLowerCase()) ? (
          // Amber é a convenção universal de "trecho realçado" (mesma cor do <mark> nativo do
          // navegador), independente de marca — exceção justificada (constituição §5), diferente
          // do achado real abaixo (aviso de busca semântica indisponível, que É estado de warning
          // do produto). O bug real aqui era faltar o par claro/escuro: amber-100 sozinho só lê bem
          // em fundo escuro.
          <mark
            key={i}
            className="bg-amber-200/70 text-amber-950 dark:bg-amber-400/25 dark:text-amber-100 rounded px-0.5"
          >
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function Base() {
  const accent = useBrandAccent();
  const { currentUser } = useAuth();
  const { confirm, dialog } = useConfirmDialog();
  // POST/PUT/reembed/generate-faq exigem ADMIN/GESTOR/CLOSER/SDR no backend (`writeRoles` em
  // `knowledge.routes.ts`); DELETE é mais restrito (só ADMIN/GESTOR). Nenhuma dessas ações era
  // escondida por papel — um VISUALIZADOR via todos os controles habilitados e só descobria a
  // falta de permissão com um 403 em inglês (`requireRole.ts`) solto numa UI em pt-BR (achado do
  // Piloto 019, mesmo padrão dos Pilotos 017/018).
  const canWrite =
    !!currentUser && hasRequiredRole(currentUser.role, ['ADMIN', 'GESTOR', 'CLOSER', 'SDR']);
  const canDelete = !!currentUser && hasRequiredRole(currentUser.role, ['ADMIN', 'GESTOR']);

  const [documents, setDocuments] = useState<KnowledgeDocumentSummary[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);

  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<KnowledgeSearchResponse | null>(null);

  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteContent, setPasteContent] = useState('');
  // `editingDoc` presente = o modal "Adicionar texto à base" está editando este documento em vez
  // de criar um novo. PUT /:id já existia, testado (reindexa e incrementa `version` quando o
  // conteúdo muda), mas sem nenhum consumidor de UI — o único jeito de "corrigir" um documento era
  // excluir e reingerir do zero, perdendo id/createdAt (achado do Piloto 019).
  const [editingDoc, setEditingDoc] = useState<KnowledgeDocumentSummary | null>(null);
  const [loadingEditContent, setLoadingEditContent] = useState(false);
  const [busyDocId, setBusyDocId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadDocuments = useCallback(async () => {
    setLoadingDocs(true);
    setLoadError(null);
    try {
      setDocuments(await knowledgeApi.list());
      setHasLoaded(true);
      setLastUpdatedAt(new Date());
    } catch (err: any) {
      setLoadError((err as Error).message);
    } finally {
      setLoadingDocs(false);
    }
  }, []);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  /** Avisa quando parte dos trechos ficou sem vetor — o usuário precisa saber que a busca está parcial. */
  const reportIngestion = useCallback(
    (title: string, chunkCount: number, embeddingFailures: number) => {
      if (embeddingFailures > 0) {
        toast.error(
          `"${title}" foi salvo, mas ${embeddingFailures} de ${chunkCount} trechos ficaram sem busca semântica. Use "Revetorizar".`,
        );
      } else {
        toast.success(`"${title}" indexado em ${chunkCount} trecho${chunkCount === 1 ? '' : 's'}.`);
      }
    },
    [],
  );

  const ingestFiles = useCallback(
    async (files: File[]) => {
      const accepted = files.filter((f) =>
        ACCEPTED_EXTENSIONS.some((ext) => f.name.toLowerCase().endsWith(ext)),
      );
      const rejected = files.filter((f) => !accepted.includes(f));

      if (rejected.length > 0) {
        toast.error(`Formato não suportado: ${rejected.map((f) => f.name).join(', ')}`);
      }
      if (accepted.length === 0) return;

      setUploading(true);
      try {
        // Sequencial de propósito: cada arquivo dispara N chamadas de embedding, e mandar
        // vários em paralelo estoura o rate limit de IA do servidor.
        for (const file of accepted) {
          try {
            const base64 = await fileToBase64(file);
            const result = await knowledgeApi.upload(file.name, base64);
            reportIngestion(result.title, result.chunkCount, result.embeddingFailures);
          } catch (err: any) {
            toast.error(`${file.name}: ${(err as Error).message}`);
          }
        }
        await loadDocuments();
      } finally {
        setUploading(false);
      }
    },
    [loadDocuments, reportIngestion],
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      void ingestFiles(Array.from(e.dataTransfer.files));
    },
    [ingestFiles],
  );

  const handleSearch = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      const trimmed = query.trim();
      if (trimmed.length < 2) {
        toast.info('Digite pelo menos 2 caracteres para buscar.');
        return;
      }

      setSearching(true);
      try {
        const response = await knowledgeApi.search(trimmed);
        setResults(response);
        if (!response.semanticAvailable) {
          toast.info('Busca semântica indisponível agora — exibindo resultados por palavra-chave.');
        }
      } catch (err: any) {
        toast.error((err as Error).message);
        setResults(null);
      } finally {
        setSearching(false);
      }
    },
    [query],
  );

  const closePasteModal = useCallback(() => {
    setPasteOpen(false);
    setEditingDoc(null);
    setPasteTitle('');
    setPasteContent('');
  }, []);

  const openCreateModal = useCallback(() => {
    setEditingDoc(null);
    setPasteTitle('');
    setPasteContent('');
    setPasteOpen(true);
  }, []);

  const handleEdit = useCallback(async (doc: KnowledgeDocumentSummary) => {
    setEditingDoc(doc);
    setPasteTitle(doc.title);
    setPasteContent('');
    setPasteOpen(true);
    setLoadingEditContent(true);
    try {
      const full = await knowledgeApi.get(doc.id);
      setPasteContent(full.content);
    } catch (err: any) {
      toast.error((err as Error).message || 'Falha ao carregar o conteúdo do documento.');
    } finally {
      setLoadingEditContent(false);
    }
  }, []);

  const handlePasteSubmit = useCallback(async () => {
    if (!pasteTitle.trim() || !pasteContent.trim()) {
      toast.error('Preencha o título e o conteúdo.');
      return;
    }
    setUploading(true);
    try {
      if (editingDoc) {
        await knowledgeApi.update(editingDoc.id, {
          title: pasteTitle.trim(),
          content: pasteContent.trim(),
        });
        toast.success(`"${pasteTitle.trim()}" atualizado.`);
      } else {
        const result = await knowledgeApi.ingestText(pasteTitle.trim(), pasteContent.trim());
        reportIngestion(result.title, result.chunkCount, result.embeddingFailures);
      }
      closePasteModal();
      await loadDocuments();
    } catch (err: any) {
      toast.error((err as Error).message);
    } finally {
      setUploading(false);
    }
  }, [pasteTitle, pasteContent, editingDoc, loadDocuments, reportIngestion, closePasteModal]);

  const handleDelete = useCallback(
    async (doc: KnowledgeDocumentSummary) => {
      if (
        !(await confirm({
          title: 'Remover documento',
          description: `Remover "${doc.title}" da base? Esta ação não pode ser desfeita.`,
          confirmLabel: 'Remover',
          variant: 'danger',
        }))
      )
        return;
      setBusyDocId(doc.id);
      try {
        await knowledgeApi.remove(doc.id);
        toast.success('Documento removido.');
        // Limpa resultados que apontavam para o documento apagado.
        setResults(
          (prev) => prev && { ...prev, hits: prev.hits.filter((h) => h.documentId !== doc.id) },
        );
        await loadDocuments();
      } catch (err: any) {
        toast.error((err as Error).message);
      } finally {
        setBusyDocId(null);
      }
    },
    [loadDocuments, confirm],
  );

  const handleReembed = useCallback(async (doc: KnowledgeDocumentSummary) => {
    setBusyDocId(doc.id);
    try {
      const { repaired, remaining } = await knowledgeApi.reembed(doc.id);
      if (repaired === 0 && remaining === 0) {
        toast.info('Todos os trechos deste documento já estavam vetorizados.');
      } else {
        toast.success(
          `${repaired} trecho(s) revetorizado(s).${remaining > 0 ? ` ${remaining} ainda falharam.` : ''}`,
        );
      }
    } catch (err: any) {
      toast.error((err as Error).message);
    } finally {
      setBusyDocId(null);
    }
  }, []);

  const handleGenerateFaq = useCallback(async (doc: KnowledgeDocumentSummary) => {
    setBusyDocId(doc.id);
    toast.info(`Gerando FAQ para "${doc.title}"... Isso pode levar alguns instantes.`);
    try {
      const response = await fetch('/api/knowledge/generate-faq', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentId: doc.id }),
      });
      if (!response.ok) throw new Error('Falha ao gerar FAQ');
      const data = await response.json();

      if (data.success && data.result) {
        toast.success('FAQ gerado com sucesso!');
        setPasteTitle(`FAQ: ${doc.title}`);
        setPasteContent(data.result);
        setPasteOpen(true);
      } else {
        throw new Error(data.error || 'Erro desconhecido');
      }
    } catch (err: any) {
      toast.error((err as Error).message);
    } finally {
      setBusyDocId(null);
    }
  }, []);

  const totalChunks = useMemo(
    () => documents.reduce((sum, d) => sum + d.chunkCount, 0),
    [documents],
  );

  return (
    // Zona de drag-and-drop de arquivo: interação só de mouse/touch por natureza (não há
    // equivalente de teclado real para "arrastar"). Usuários de teclado/leitor de tela têm o
    // caminho real de upload via input[type=file] + botão (fileInputRef, abaixo), então esta
    // região não é a única forma de subir um documento.
    // biome-ignore lint/a11y/noStaticElementInteractions: drag-and-drop é mouse-only por natureza, ver comentário acima
    <div
      role="presentation"
      className="p06-surface flex-1 overflow-y-auto bg-transparent p-4 md:p-8 relative transition-colors duration-1000"
      onDragOver={(e) => {
        if (!canWrite) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={canWrite ? handleDrop : undefined}
    >
      <div className="fixed top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-brand/10 blur-[120px] pointer-events-none" />
      <div className="fixed bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-brand-2/10 blur-[120px] pointer-events-none" />

      <div className="max-w-6xl mx-auto space-y-6">
        {/* Cabeçalho */}
        <PageTitleCard
          title="Base de Conhecimento"
          subtitle={
            loadingDocs
              ? 'Carregando…'
              : `${documents.length} documento${documents.length === 1 ? '' : 's'} · ${totalChunks} trecho${totalChunks === 1 ? '' : 's'} indexado${totalChunks === 1 ? '' : 's'}`
          }
          icon={<Database className="h-5 w-5" />}
          accent="iris"
          actions={
            canWrite && (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={openCreateModal}
                  disabled={uploading}
                >
                  <Type className="w-4 h-4 mr-2" /> Colar texto
                </Button>
                <Button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                >
                  {uploading ? (
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4 mr-2" />
                  )}
                  {uploading ? 'Indexando…' : 'Enviar arquivo'}
                </Button>
              </div>
            )
          }
        />

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPTED_EXTENSIONS.join(',')}
          className="hidden"
          onChange={(e) => {
            void ingestFiles(Array.from(e.target.files ?? []));
            // Zera para permitir reenviar o mesmo arquivo depois de um erro.
            e.target.value = '';
          }}
        />

        {/* Busca */}
        <form onSubmit={handleSearch}>
          <div className="relative group">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-brand/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-700 z-20 rounded-t-2xl" />
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-ink-2 group-hover:text-brand transition-colors" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Pergunte em linguagem natural: como reduzir sinistro de carga?"
              className="w-full bg-surface-elevated/70 backdrop-blur-xl border border-line/80 shadow-[0_20px_40px_rgba(0,0,0,0.03)] rounded-2xl pl-12 pr-32 py-4 text-sm text-ink placeholder-ink-2 outline-none transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-300 focus:border-brand/50 focus:ring-1 focus:ring-brand/30 hover:bg-surface-interactive/60"
            />
            <Button
              type="submit"
              soundClick
              className="absolute right-2 top-1/2 -translate-y-1/2 motion-safe:active:scale-95 transition-transform"
              disabled={searching}
            >
              {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Buscar'}
            </Button>
          </div>
        </form>

        {/* Resultados */}
        {results && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink-2">
                {results.hits.length === 0
                  ? 'Nenhum trecho encontrado'
                  : `${results.hits.length} trecho${results.hits.length === 1 ? '' : 's'} relevante${results.hits.length === 1 ? '' : 's'}`}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setResults(null);
                  setQuery('');
                }}
                className="text-xs text-ink-2 hover:text-ink transition-colors"
              >
                Limpar busca
              </button>
            </div>

            {!results.semanticAvailable && (
              <div className="flex items-center gap-2 text-xs text-warning-active dark:text-warning bg-warning/10 border border-warning/20 rounded-xl px-4 py-3">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Busca semântica fora do ar — estes resultados vieram só de palavra-chave.
              </div>
            )}

            {results.hits.map((hit) => (
              <Card key={hit.chunkId} padding="sm" className="hover:border-line transition-colors">
                <div className="flex items-start justify-between gap-4 mb-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className={`w-4 h-4 shrink-0 ${accent.text}`} />
                    <span className="text-sm font-semibold text-ink truncate">
                      {hit.documentTitle}
                    </span>
                    <span className="text-[11px] text-ink-2 shrink-0">
                      trecho #{hit.chunkIndex + 1}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {hit.matchedBy.includes('semantic') && (
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-800 dark:text-violet-300 flex items-center gap-1">
                        <Sparkles className="w-3 h-3" /> semântico
                      </span>
                    )}
                    {hit.matchedBy.includes('keyword') && (
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-info/15 text-info-active dark:text-info">
                        termo
                      </span>
                    )}
                    {/* rerankScore só vem preenchido quando o reranking via LLM está habilitado no
                        backend (KNOWLEDGE_RERANK_ENABLED) e teve sucesso pra este trecho — dado real
                        que já chegava na resposta da busca mas nunca era exibido (achado do Piloto
                        019): sem isso o usuário não tinha como saber que a ordem dos resultados foi
                        reordenada por IA além do RRF. */}
                    {hit.rerankScore != null && (
                      <span
                        className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-brand/15 text-brand-ink dark:text-brand flex items-center gap-1"
                        title="Reordenado por IA (reranking) — pontuação de relevância de 0 a 100"
                      >
                        <ArrowUpDown className="w-3 h-3" /> IA {Math.round(hit.rerankScore)}
                      </span>
                    )}
                    {hit.similarity != null && (
                      <span className="text-[10px] font-mono text-ink-2">
                        {(hit.similarity * 100).toFixed(0)}%
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-sm text-ink-2 leading-relaxed whitespace-pre-wrap">
                  <Highlighted text={hit.content} query={results.query} />
                </p>
              </Card>
            ))}

            {results.hits.length === 0 && (
              <Card padding="lg" className="text-center">
                <Search className="w-10 h-10 mx-auto mb-3 text-ink-2" />
                <p className="text-sm text-ink-2">
                  Nada encontrado para “{results.query}”. Tente outras palavras ou envie mais
                  documentos.
                </p>
              </Card>
            )}
          </div>
        )}

        {/* Editor IA */}
        {canWrite && (
          <div className="pt-2">
            <EditorIA />
          </div>
        )}

        {/* Documentos */}
        <div className="space-y-3 pt-6 border-t border-line">
          <h2 className="text-sm font-semibold text-ink-2">Documentos</h2>

          {/* Estados canônicos: erro sem carga anterior é alert; erro com
              documentos exibidos é stale; recarga não apaga a lista. */}
          {loadingDocs && !hasLoaded && !loadError && (
            <Card padding="lg">
              <LoadingState variant="skeleton" label="Carregando documentos…" />
            </Card>
          )}

          {loadError && !hasLoaded && !loadingDocs && (
            <ErrorState
              title="Não foi possível carregar os documentos"
              message={loadError}
              onRetry={() => void loadDocuments()}
            />
          )}

          {loadError && hasLoaded && (
            <StaleDataIndicator
              message={`Não foi possível atualizar — exibindo os documentos anteriores. ${loadError}`}
              lastUpdated={lastUpdatedAt ?? undefined}
              onRefresh={() => void loadDocuments()}
              isRefreshing={loadingDocs}
            />
          )}

          {hasLoaded && !loadingDocs && !loadError && documents.length === 0 && (
            <Card padding="lg" className="text-center border-dashed">
              <div role="status" aria-live="polite">
                <Database className="w-12 h-12 mx-auto mb-4 text-ink-2" aria-hidden="true" />
                <h3 className="text-lg font-semibold text-title-teal mb-1">
                  Nenhum documento ainda
                </h3>
                <p className="text-sm text-ink-2 mb-5 max-w-md mx-auto">
                  Envie propostas, playbooks, tabelas de preço ou apresentações. O conteúdo vira
                  busca semântica para toda a equipe comercial.
                </p>
                {canWrite && (
                  <>
                    <div className="flex items-center justify-center gap-2">
                      <Button type="button" onClick={() => fileInputRef.current?.click()}>
                        <Upload className="w-4 h-4 mr-2" /> Enviar arquivo
                      </Button>
                      <Button type="button" variant="outline" onClick={openCreateModal}>
                        <Type className="w-4 h-4 mr-2" /> Colar texto
                      </Button>
                    </div>
                    <p className="text-[11px] text-ink-2 mt-4">
                      Aceita {ACCEPTED_EXTENSIONS.join(', ')} — ou arraste os arquivos para esta
                      tela.
                    </p>
                  </>
                )}
              </div>
            </Card>
          )}

          {documents.map((doc) => (
            <Card key={doc.id} padding="sm" className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <FileText className="w-5 h-5 text-ink-2 shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-semibold text-ink truncate">{doc.title}</p>
                    {/* version >1 só acontece quando o conteúdo foi editado (updateDocument
                        incrementa só nesse caso) — campo real do schema (Onda 40, auditoria
                        "RAG: document version/freshness ausente") nunca exibido antes deste
                        piloto. */}
                    {doc.version > 1 && (
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-info/15 text-info-active dark:text-info shrink-0">
                        editado · v{doc.version}
                      </span>
                    )}
                    {/* metadata.truncated é gravado silenciosamente na ingestão/reindexação quando
                        o documento excede MAX_CHUNKS_PER_DOCUMENT (ingestion.service.ts) — sem
                        aviso na UI, o usuário confiava numa base que perdeu parte do conteúdo sem
                        saber (achado do Piloto 019, valor de segurança de dado). */}
                    {doc.metadata?.truncated && (
                      <span
                        className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-warning/15 text-warning-active dark:text-warning shrink-0 flex items-center gap-1"
                        title={`Conteúdo truncado na indexação: ${doc.metadata.originalChunkCount ?? '?'} trecho(s) gerado(s), só os primeiros ${doc.chunkCount} foram indexados.`}
                      >
                        <AlertTriangle className="w-3 h-3" /> truncado
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-ink-2">
                    {doc.chunkCount} trecho{doc.chunkCount === 1 ? '' : 's'} ·{' '}
                    {formatDate(doc.createdAt)}
                    {doc.sourceName
                      ? ` · ${doc.sourceName}`
                      : doc.sourceType === 'text' && ' · texto colado'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {canWrite && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleGenerateFaq(doc)}
                      disabled={busyDocId === doc.id}
                      title="Gerar FAQ Automático com IA"
                      aria-label={`Gerar FAQ automático para ${doc.title}`}
                      className="p-2 rounded-lg text-ink-2 hover:text-brand-ink dark:hover:text-brand-2 hover:bg-brand/10 transition-colors disabled:opacity-40"
                    >
                      {busyDocId === doc.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <FileQuestion className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleEdit(doc)}
                      disabled={busyDocId === doc.id}
                      title="Editar documento"
                      aria-label={`Editar ${doc.title}`}
                      className="p-2 rounded-lg text-ink-2 hover:text-ink hover:bg-surface-2 transition-colors disabled:opacity-40"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReembed(doc)}
                      disabled={busyDocId === doc.id}
                      title="Regerar embeddings que falharam"
                      aria-label={`Regerar embeddings de ${doc.title}`}
                      className="p-2 rounded-lg text-ink-2 hover:text-ink hover:bg-surface-2 transition-colors disabled:opacity-40"
                    >
                      {busyDocId === doc.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <RefreshCw className="w-4 h-4" />
                      )}
                    </button>
                  </>
                )}
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(doc)}
                    disabled={busyDocId === doc.id}
                    title="Remover documento"
                    aria-label={`Remover ${doc.title}`}
                    className="p-2 rounded-lg text-ink-2 hover:text-danger-active dark:hover:text-danger hover:bg-danger/10 transition-colors disabled:opacity-40"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </Card>
          ))}
        </div>
      </div>

      {/* Overlay de arrastar-e-soltar */}
      {dragging && (
        <div
          className={`fixed inset-0 z-50 flex items-center justify-center bg-ink/60 backdrop-blur-sm border-4 border-dashed ${accent.border} pointer-events-none`}
        >
          <div className="text-center">
            <Upload className={`w-16 h-16 mx-auto mb-4 ${accent.text}`} />
            <p className="text-xl font-bold text-white">Solte para indexar</p>
            <p className="text-sm text-white/70 mt-1">{ACCEPTED_EXTENSIONS.join(', ')}</p>
          </div>
        </div>
      )}

      {/* Modal de texto colado / edição de documento existente */}
      {pasteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 backdrop-blur-sm p-6">
          <Card className="w-full max-w-2xl bh-module-panel-enter" accentBar>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-title-teal">
                {editingDoc ? 'Editar documento' : 'Adicionar texto à base'}
              </h2>
              <button
                type="button"
                onClick={closePasteModal}
                aria-label="Fechar"
                className="p-1 rounded-lg text-ink-2 hover:text-ink hover:bg-surface-2 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <input
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                placeholder="Título — ex: Playbook de objeções 2026"
                disabled={loadingEditContent}
                className="w-full bg-surface-2 border border-line rounded-xl px-4 py-3 text-sm text-ink placeholder-ink-2 outline-none focus:border-brand transition-colors disabled:opacity-60"
              />
              {loadingEditContent ? (
                <div className="flex items-center justify-center gap-2 text-sm text-ink-2 py-10">
                  <Loader2 className="w-4 h-4 animate-spin" /> Carregando conteúdo…
                </div>
              ) : (
                <textarea
                  aria-label="Conteúdo colado para a base de conhecimento"
                  value={pasteContent}
                  onChange={(e) => setPasteContent(e.target.value)}
                  rows={12}
                  placeholder="Cole aqui o conteúdo que a equipe precisa consultar…"
                  className="w-full bg-surface-2 border border-line rounded-xl px-4 py-3 text-sm text-ink placeholder-ink-2 outline-none focus:border-brand transition-colors resize-none"
                />
              )}
              <p className="text-xs text-ink-2">
                {pasteContent.length.toLocaleString('pt-BR')} caracteres
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 mt-5 pt-4 border-t border-line">
              <Button
                type="button"
                variant="outline"
                onClick={closePasteModal}
                disabled={uploading}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                onClick={() => void handlePasteSubmit()}
                loading={uploading}
                disabled={loadingEditContent}
              >
                {uploading
                  ? editingDoc
                    ? 'Salvando…'
                    : 'Indexando…'
                  : editingDoc
                    ? 'Salvar alterações'
                    : 'Indexar'}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {dialog}
    </div>
  );
}
