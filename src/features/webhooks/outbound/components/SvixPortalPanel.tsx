/**
 * Painel do portal de webhooks outbound (Svix self-hosted).
 * Agente 31 Noa — desenho da UI; revisão de design system da Agente 33 (Célia).
 *
 * Não monta rota nem item de navegação: o wiring do BFF é do Agente 22 (Hugo)
 * e a entrada P07 "Webhooks" é lote separado (ver mapa de navegação da Noa).
 * Quem montar esta tela decide onde ela vive; aqui só o painel.
 *
 * Só expõe o que o BFF real oferece (Lia, portal.routes.ts): listar/criar/
 * desabilitar endpoints, listar mensagens e reenviar. Sem rotação de segredo,
 * sem edição de endpoint, sem recover — o BFF não tem essas rotas.
 * S3 (aceite Violeta): desabilitar exige confirmação inline; reativar NÃO
 * existe no BFF (sem rota enable) — a tela declara isso antes e depois, sem
 * fingir caminho de volta. S4: mensagem não tem estado de entrega no BFF
 * (attempts não expostos) — nenhum badge inventado; lacuna declarada.
 * Escrita só ADMIN/GESTOR (mesma régua do BFF; o backend continua autoridade).
 * Sem Svix configurado, o BFF não monta e o painel mostra estado desligado
 * real — nenhum dado simulado como real.
 */
import { AlertTriangle, Ban, Plus, RefreshCw, Send, Webhook } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '../../../../components/ui/Badge.js';
import { Button } from '../../../../components/ui/Button.js';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../../components/ui/Card.js';
import { EmptyState } from '../../../../components/ui/EmptyState.js';
import { useAuth } from '../../../../contexts/AuthContext.js';
import { hasRequiredRole } from '../../../../lib/auth/authorization.js';
import { toast } from '../../../../lib/toast.js';
import {
  createSvixEndpoint,
  disableSvixEndpoint,
  loadSvixPortal,
  resendSvixMessage,
  type SvixPortalState,
  validatePortalEndpointUrl,
} from './svixPortal.api.js';

const EVENT_LABEL: Record<string, string> = {
  'deal.won': 'Negócio ganho',
  'deal.lost': 'Negócio perdido',
  'meeting.scheduled': 'Reunião agendada',
};

function eventLabel(eventType: string): string {
  return EVENT_LABEL[eventType] ?? eventType;
}

function formatTimestamp(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('pt-BR');
}

export function SvixPortalPanel() {
  const { currentUser } = useAuth();
  const canWrite = currentUser
    ? hasRequiredRole(currentUser.role, ['ADMIN', 'GESTOR'])
    : false;

  const [state, setState] = useState<SvixPortalState | null>(null);
  const [url, setUrl] = useState('');
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // S3: confirmação inline antes de desabilitar (ação sem reativação na UI).
  const [confirmDisableId, setConfirmDisableId] = useState<string | null>(null);
  // R1 do G4 (Silas): segredo de endpoint nunca é exibido por inteiro na UI
  // nem retido em estado. Revelar exige ação auditada no BFF, que ainda não
  // existe — até lá, a tela só confirma a criação, com o valor mascarado.
  const [endpointCreated, setEndpointCreated] = useState(false);

  const reload = useCallback(async () => {
    setState(await loadSvixPortal());
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const toggleType = (eventType: string) => {
    setSelectedTypes((prev) =>
      prev.includes(eventType) ? prev.filter((t) => t !== eventType) : [...prev, eventType],
    );
  };

  const handleCreate = async () => {
    const validUrl = validatePortalEndpointUrl(url);
    if (!validUrl) {
      setUrlError('Informe uma URL https pública, sem credenciais embutidas.');
      return;
    }
    setUrlError(null);
    setBusyId('create');
    try {
      await createSvixEndpoint({ url: validUrl, filterTypes: selectedTypes });
      setEndpointCreated(true);
      setUrl('');
      setSelectedTypes([]);
      toast.success('Endpoint de webhook criado.');
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao criar o endpoint.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDisable = async (endpointId: string) => {
    setBusyId(endpointId);
    try {
      await disableSvixEndpoint(endpointId);
      setConfirmDisableId(null);
      toast.success('Endpoint desabilitado.');
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao desabilitar o endpoint.');
    } finally {
      setBusyId(null);
    }
  };

  const handleResend = async (messageId: string) => {
    setBusyId(messageId);
    try {
      await resendSvixMessage(messageId);
      toast.success('Mensagem reenviada para o endpoint.');
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao reenviar a mensagem.');
    } finally {
      setBusyId(null);
    }
  };

  if (state === null) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Webhooks de saída</CardTitle>
          <CardDescription>
            <span role="status">Carregando endpoints e mensagens…</span>
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (state.kind === 'disabled') {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Webhooks de saída</CardTitle>
          <CardDescription>
            <span role="status">
              A entrega de webhooks ainda não está ativada para esta organização. Quando for
              ativada, os endpoints e o histórico de entregas aparecem aqui.
            </span>
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (state.kind === 'error') {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Webhooks de saída</CardTitle>
          <CardDescription>Não foi possível carregar o portal agora.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <p
            role="alert"
            className="flex items-center gap-2 text-sm text-danger-active dark:text-danger"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {state.message}
          </p>
          <Button type="button" variant="outline" onClick={() => void reload()}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Tentar novamente
          </Button>
        </CardContent>
      </Card>
    );
  }

  const { catalog, endpoints, messages } = state;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Webhook className="h-5 w-5" aria-hidden="true" />
            Webhooks de saída
          </CardTitle>
          <CardDescription>
            Envie eventos da sua organização para um endereço https seu. O histórico de
            mensagens recentes aparece abaixo.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {endpointCreated && (
            <div
              role="status"
              className="rounded-card border border-line bg-surface-2 p-4 text-sm text-ink"
            >
              <p className="font-semibold">Segredo de assinatura do novo endpoint</p>
              <p className="mt-1 font-mono text-xs" aria-label="Segredo mascarado">••••••••••••</p>
              <p className="mt-2 text-ink-2">
                O segredo não é exibido nesta tela. Revelar o valor exige uma ação auditada,
                ainda não disponível — sem ela, trate o endpoint como sem segredo acessível e
                não prometa a conferência de assinatura a quem recebe.
              </p>
              <Button
                type="button"
                variant="outline"
                className="mt-3"
                onClick={() => setEndpointCreated(false)}
              >
                Entendi
              </Button>
            </div>
          )}

          {!canWrite && (
            <p
              role="note"
              className="rounded-card border border-line bg-surface-2 p-4 text-sm text-ink-2"
            >
              Seu papel permite acompanhar endpoints e mensagens, mas não criar, desabilitar ou
              reenviar. Para essas ações, peça a uma pessoa administradora ou gestora da
              organização.
            </p>
          )}

          {canWrite && (
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                void handleCreate();
              }}
            >
              <div
                role="note"
                className="rounded-card border border-line bg-surface-2 p-4 text-sm text-ink"
              >
                <p className="font-semibold">Antes de criar: sobre o segredo de assinatura</p>
                <p className="mt-1 text-ink-2">
                  O segredo do endpoint não é exibido nesta tela, nem depois da criação.
                  Revelar o valor exige uma ação auditada, ainda não disponível. Crie o endpoint
                  ciente de que, por enquanto, quem recebe não terá o segredo para conferir a
                  assinatura das entregas.
                </p>
              </div>
              <div>
                <label htmlFor="svix-endpoint-url" className="text-sm font-semibold text-ink">
                  Novo endpoint
                </label>
                <input
                  id="svix-endpoint-url"
                  type="url"
                  inputMode="url"
                  placeholder="https://seu-sistema.exemplo.com/webhooks"
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  aria-invalid={urlError ? true : undefined}
                  aria-describedby={urlError ? 'svix-endpoint-url-error' : undefined}
                  className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                />
                {urlError && (
                  <p
                    id="svix-endpoint-url-error"
                    role="alert"
                    className="mt-1 text-sm text-danger-active dark:text-danger"
                  >
                    {urlError}
                  </p>
                )}
              </div>
              <fieldset>
                <legend className="text-sm font-semibold text-ink">Eventos enviados</legend>
                <p className="text-sm text-ink-2">
                  Sem seleção, o endpoint recebe todos os eventos do catálogo.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {catalog.eventTypes.map((eventType) => (
                    <label
                      key={eventType}
                      className="flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm text-ink"
                    >
                      <input
                        type="checkbox"
                        checked={selectedTypes.includes(eventType)}
                        onChange={() => toggleType(eventType)}
                        className="h-4 w-4 accent-brand"
                      />
                      {eventLabel(eventType)}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Button type="submit" disabled={busyId === 'create'}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Criar endpoint
              </Button>
            </form>
          )}

          <section aria-label="Endpoints cadastrados">
            <h3 className="text-sm font-semibold text-ink">Endpoints cadastrados</h3>
            {endpoints.length === 0 ? (
              <EmptyState
                title="Nenhum endpoint cadastrado"
                description={
                  canWrite
                    ? 'Cadastre um endereço https acima para começar a receber eventos.'
                    : 'Nenhum endereço recebe eventos desta organização ainda.'
                }
              />
            ) : (
              <ul className="mt-3 space-y-3">
                {endpoints.map((endpoint) => (
                  <li
                    key={endpoint.id}
                    className="flex flex-wrap items-center gap-3 rounded-card border border-line p-4"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="break-all text-sm font-semibold text-ink">{endpoint.url}</p>
                      <p className="mt-1 text-sm text-ink-2">
                        {endpoint.filterTypes.length > 0
                          ? endpoint.filterTypes.map(eventLabel).join(' · ')
                          : 'Todos os eventos do catálogo'}
                        {endpoint.createdAt
                          ? ` · criado em ${formatTimestamp(endpoint.createdAt)}`
                          : ''}
                      </p>
                    </div>
                    <Badge variant={endpoint.disabled ? 'secondary' : 'success'}>
                      {endpoint.disabled ? 'Desabilitado' : 'Ativo'}
                    </Badge>
                    {canWrite && !endpoint.disabled && confirmDisableId !== endpoint.id && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busyId === endpoint.id}
                        onClick={() => setConfirmDisableId(endpoint.id)}
                        aria-label={`Desabilitar endpoint ${endpoint.url}`}
                      >
                        <Ban className="h-4 w-4" aria-hidden="true" />
                        Desabilitar
                      </Button>
                    )}
                    {endpoint.disabled && (
                      <p className="w-full text-sm text-ink-2">
                        Este endpoint não recebe entregas. A reativação ainda não está disponível
                        nesta tela.
                      </p>
                    )}
                    {canWrite && !endpoint.disabled && confirmDisableId === endpoint.id && (
                      <div
                        role="group"
                        aria-label={`Confirmar desabilitação de ${endpoint.url}`}
                        className="w-full rounded-card border border-line bg-surface-2 p-4"
                      >
                        <p className="text-sm font-semibold text-ink">
                          Desabilitar este endpoint?
                        </p>
                        <p className="mt-1 text-sm text-ink-2">
                          Ele para de receber entregas imediatamente. A reativação ainda não está
                          disponível nesta tela — depois de desabilitar, não há como voltar por
                          aqui.
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="destructive"
                            disabled={busyId === endpoint.id}
                            onClick={() => void handleDisable(endpoint.id)}
                            aria-label={`Confirmar desabilitação do endpoint ${endpoint.url}`}
                          >
                            <Ban className="h-4 w-4" aria-hidden="true" />
                            Confirmar desabilitação
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={busyId === endpoint.id}
                            onClick={() => setConfirmDisableId(null)}
                          >
                            Cancelar
                          </Button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Mensagens recentes</CardTitle>
          <CardDescription>
            Histórico de eventos gerados para os endpoints. Reenviar entrega a mesma mensagem de
            novo — seu sistema deve ignorar duplicatas pelo identificador da mensagem. O estado de
            entrega de cada mensagem ainda não é exibido aqui.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {messages.length === 0 ? (
            <EmptyState
              title="Nenhuma mensagem ainda"
              description="Quando um evento do catálogo acontecer, ele aparece aqui."
            />
          ) : (
            <ul className="space-y-3">
              {messages.map((message) => (
                <li
                  key={message.id}
                  className="flex flex-wrap items-center gap-3 rounded-card border border-line p-4"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-ink">
                      {message.eventType ? eventLabel(message.eventType) : 'Evento'}
                    </p>
                    <p className="mt-1 break-all text-sm text-ink-2">
                      {formatTimestamp(message.timestamp)} · {message.id}
                    </p>
                  </div>
                  {canWrite && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busyId === message.id}
                      onClick={() => void handleResend(message.id)}
                      aria-label={`Reenviar mensagem ${message.id}`}
                    >
                      <Send className="h-4 w-4" aria-hidden="true" />
                      Reenviar
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
