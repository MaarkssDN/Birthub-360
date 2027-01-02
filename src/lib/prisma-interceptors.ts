import { Prisma } from '@prisma/client';
import { sessionTokenHash, sessionTokenHashCandidates } from './crypto/authTokenIndex.js';
import { ENCRYPTED_MODEL_FIELDS, encryptSensitiveFields } from './crypto/piiFields.js';
import { computeContactPiiIndexes } from './crypto/piiIndex.js';
import { encryptField, tryDecryptField } from './crypto/secretFields.js';
import { logger } from './logger.js';
import { TENANT_INJECTED_MODELS } from './tenant-scoping-registry.js';

// Interceptores PUROS da extensão `$allOperations` do Prisma Client (src/lib/prisma.ts),
// extraídos para este módulo sem nenhuma dependência de `@prisma/client` instanciado/`pg`/
// `prom-client` — mesmo padrão já usado por `src/lib/crypto/piiFields.ts` — justamente para que
// cada etapa do pipeline de interceptação (injeção de tenant, cifragem de PII em escrita, filtro
// de soft delete em leitura, allowlist de bypass de RLS, descriptografia aninhada de PII) possa
// ser testada em unidade de forma isolada, sem importar prisma.ts inteiro (que cria um `Pool`
// do `pg` e registra métricas Prometheus no top-level do módulo).
//
// TAREFA-SANEAMENTO-013 (BT360-DT-0010, handoff
// .agents/handoffs/onda-saneamento-20261110/00-para-01-hotspot-arquitetural-critico-em-src-lib-prisma-ts-acumulando-multiplas.md):
// prisma.ts acumulava TODAS as responsabilidades do ORM num único arquivo de ~930 linhas;
// esta extração é deliberadamente cirúrgica — só a lógica de transformação de args/decisão de
// bypass, que é pura e autocontida. A orquestração que depende do client (`executeWithRls`,
// transação interativa, propagação de tx, auditoria e fila de busca) permanece em prisma.ts.
// Nenhuma mudança de comportamento: cada função abaixo é uma cópia fiel do bloco que existia
// inline em `$allOperations`, incluindo mutação in-place de `args` (o Prisma reusa o mesmo
// objeto de args na operação seguinte da cadeia de extensão).

/**
 * Allowlist de models para os quais `bypassRls` tem efeito EM PRODUÇÃO. Fora de produção
 * (`NODE_ENV !== 'production'`), `bypassRls` vale para qualquer model — ver comentário do
 * ponto de chamada em prisma.ts e os testes de integração que dependem disso.
 *
 * BitrixConnection entrou nesta allowlist só para o lookup de bootstrap do webhook de
 * entrada do Bitrix (ver bitrix.webhook.ts): a rota recebe apenas um connectionId (cuid,
 * não adivinhável) na URL e um segredo no corpo, sem JWT — não há tenant conhecido até
 * achar a conexão. O mesmo modelo de confiança das tabelas de identidade abaixo (um
 * token/id opaco É a credencial, não o "estar logado"). O bypass aqui só cobre esta ÚNICA
 * query (findUnique por id); toda leitura/escrita seguinte roda dentro de
 * requestContext.run({ tenantId: connection.organizationId }) com RLS normal, igual ao
 * padrão já usado pelo lookup de Organization em runBitrixSyncTick (syncRules.ts).
 * FeatureFlag entrou nesta allowlist por um motivo diferente das tabelas de identidade
 * acima: não tem organizationId (catálogo global, ver prisma/schema.prisma), e é
 * sincronizada em server.ts no BOOT do processo (featureFlagsService.syncRegistry()),
 * antes de qualquer request HTTP existir — logo sem tenantId nem sessão possíveis. A
 * policy de RLS da tabela (app_context_policy, ver migration
 * 20260815030000_feature_flags_and_bug_reports) exige app.bypass_rls='on' nesse caso
 * porque `INSERT ... ON CONFLICT DO UPDATE` (o que Prisma `upsert` gera) precisa da
 * visibilidade da cláusula USING para checar conflito, mesmo indo pelo ramo de INSERT.
 * Sem este bypass, o catálogo de flags nunca seria semeado em produção. Zero risco de
 * vazamento cross-tenant: a tabela não tem nenhuma linha "de uma organização" para vazar.
 * CadenceRun/CadenceSequence entraram nesta allowlist pelo mesmo motivo já documentado acima
 * para BitrixConnection: o worker de cadência (CYC-008, onda-19) precisa descobrir QUAIS
 * organizações têm CadenceRun ativo antes de saber qual tenant escopar — sem isso, a
 * varredura cross-tenant devolve sempre 0 linhas em produção (confirmado por teste de
 * integração real: FORCE ROW LEVEL SECURITY nessas tabelas nega qualquer leitura sem
 * app.current_tenant_id OU app.bypass_rls setados, e nenhum dos dois é setado numa query sem
 * contexto de request). bypassRls só cobre esta descoberta inicial: assim que o worker sabe o
 * `organizationId` de cada run, todo o resto do ciclo (`advanceCadenceRun`, dispatch,
 * gravação em CadenceTouchAttempt) roda escopado normalmente por tenant, sem bypass — nenhum
 * dado de outra organização é lido além da lista de runs ativos e das sequências que eles
 * referenciam (nenhuma delas contém credencial ou dado pessoal do lead, diferente de
 * BitrixConnection).
 * Lead entrou nesta allowlist pelo MESMO motivo e pelo MESMO teste de integração real que
 * confirmou CadenceRun/CadenceSequence: `followUp.worker.ts` (job diário de follow-up de
 * WhatsApp, cron 0 9 * * *) varre leads elegíveis de TODAS as organizações antes de saber
 * qual tenant escopar, exatamente como o worker de cadência. Sem isto, essa varredura
 * sempre devolvia 0 linhas em produção — o follow-up automático nunca disparava para
 * ninguém, silenciosamente (nenhum erro, nenhum log de falha: o worker via "0 leads
 * elegíveis hoje" e seguia em frente). O `include: { contact: true }` da mesma query
 * também precisa do bypass: a política de RLS é por sessão Postgres (`app.bypass_rls`),
 * não por model do Prisma, então o JOIN para Contact dentro dessa MESMA transação herda o
 * mesmo bypass — inerente ao que este worker já precisa fazer (ler telefone de leads de
 * qualquer tenant para decidir quem mensagear), não uma exposição nova. bypassRls só cobre
 * esta descoberta inicial: o envio real e o `Lead.update` seguinte rodam escopados por
 * tenant (`requestContext.run({ tenantId: lead.organizationId })`), sem bypass.
 * CrmCommercialDocument entrou nesta allowlist pelo MESMO motivo/modelo de confiança já
 * documentado acima para BitrixConnection: a rota pública de rastreamento de visualização
 * (CYC-005, onda 25 — `GET /api/public/proposals/:token/view`, sem authenticateToken)
 * recebe só um `publicToken` opaco (uuid, não adivinhável) na URL — não há tenant conhecido
 * até achar o documento. O bypass aqui cobre só o `findUnique` por `publicToken`; a
 * atualização real de `viewCount`/`firstViewedAt`/`lastViewedAt`/`status` roda dentro de
 * `requestContext.run({ tenantId: doc.organizationId })` com RLS normal, igual ao lookup de
 * BitrixConnection.
 * AILog entrou nesta allowlist por um motivo DIFERENTE de todos os anteriores: não é uma
 * descoberta de bootstrap (achar o tenant e depois voltar a operar escopado) — é uma leitura
 * agregada genuinamente cross-tenant, permanente, usada pelo circuit breaker de orçamento
 * mensal de IA (AI-011, `src/lib/ai/budget.ts`), que precisa saber o custo acumulado de IA
 * da PLATAFORMA inteira no mês corrente antes de cada chamada, não de uma organização por
 * vez. Seguro porque a única operação que usa este bypass é `prisma.aILog.aggregate({ _sum:
 * { cost: true } })` — devolve um único número somado, nunca uma linha, nunca um
 * organizationId específico; nenhuma API expõe esse bypass a um tenant (é lido só dentro do
 * próprio gateway de IA, uma decisão interna de bloquear ou não a chamada). Continua sem
 * bypass a leitura por-organização já existente (`usageService.summary`/`GET /api/usage`,
 * escopada normalmente por `requestContext.run({ tenantId })`).
 * Company foi CONSIDERADO para esta allowlist (accountIntelligenceInsights.worker.ts/
 * newsMonitor.worker.ts precisavam descobrir contas cross-tenant) e revertido:
 * `tests/integration/rls-bypass-allowlist.test.ts` prova, a nível de banco, que Company foi
 * deliberadamente excluído do bypass pela migration 20260825120000 (ITEM-02) — dado
 * comercial sensível, raio de explosão maior que as tabelas de bootstrap/sessão já aqui. Os
 * dois workers descobrem organização por organização via bypass em `Organization` (já
 * permitido abaixo) e escopam `Company` por tenant real (`requestContext.run({ tenantId })`)
 * a cada organização — nunca leem `Company` sob bypass.
 * PublicBookingLink entrou nesta allowlist pelo MESMO motivo/modelo de confiança já
 * documentado acima para CrmCommercialDocument: as duas rotas públicas de agendamento
 * (`GET`/`POST /api/public/book/:slug`, sem authenticateToken) recebem só um `slug` opaco
 * (regex restrita, não sequencial) na URL — não há tenant conhecido até achar o link.
 * Achado real (auditoria de release-readiness, database-integrity): a tabela nunca teve
 * RLS habilitada via migration (ver `20260908090000_public_booking_link_create_and_rls`),
 * e o `findUnique` por slug em `booking.routes.ts` roda sem bypass — habilitar RLS sem
 * este bypass quebraria a busca pública em produção (a policy negaria a linha sem
 * `app.current_tenant_id`/`app.bypass_rls` setados). O bypass aqui cobre só o `findUnique`
 * por `slug`; o restante do fluxo (criação de Company/Contact/Lead/Activity a partir do
 * agendamento) já roda escopado por tenant real (`requestContext.run({ tenantId:
 * link.organizationId })`), igual ao lookup de CrmCommercialDocument/BitrixConnection.
 * VoiceHubConnection entrou nesta allowlist pelo MESMO motivo/modelo de confiança já
 * documentado acima para BitrixConnection (ACH-06-01): o webhook de resultado de ligação
 * do Birth Voices Hub (`birthVoice.webhook.ts::handleWebhook`) é uma rota única
 * compartilhada por todas as organizações, sem JWT nem `connectionId` na URL — o
 * `organizationId` do payload não é confiável até a assinatura HMAC bater contra o
 * segredo de UMA conexão específica. O bypass aqui cobre só o `findMany` por
 * `organizationId` (candidato, ainda não confiável) usado para escolher quais segredos
 * tentar; toda escrita seguinte (`recordCallResult`) já roda dentro de
 * `requestContext.run({ tenantId: organizationId })` com RLS normal, só depois de a
 * assinatura ter validado esse organizationId.
 *
 * As tabelas de identidade do Better Auth (User/Organization/Session/Account/Verification)
 * são o caso original: as rotas de login/signup/sessão precisam localizar usuário/sessão/
 * organização antes de haver um tenant conhecido.
 */
export const BYPASS_RLS_ALLOWED_MODELS = [
  'User',
  'Organization',
  'Session',
  'Account',
  'Verification',
  'BitrixConnection',
  'FeatureFlag',
  'CadenceRun',
  'CadenceSequence',
  'Lead',
  'CrmCommercialDocument',
  'CrmDocumentSignatureRequest',
  'AILog',
  'PublicBookingLink',
  'VoiceHubConnection',
  'APIKey',
];

/**
 * Resolve se o `bypassRls` do requestContext vale para ESTA operação. `isProduction` é
 * passado explicitamente (em vez de ler `env.NODE_ENV` aqui) para manter este módulo livre de
 * dependência de `src/config/env.ts` e testável em qualquer ambiente.
 */
export function resolveBypassRls(
  rawBypassRls: boolean,
  model: string,
  isProduction: boolean,
): boolean {
  return rawBypassRls && (!isProduction || BYPASS_RLS_ALLOWED_MODELS.includes(model));
}

/**
 * Models auditáveis: toda escrita (create/update/delete) gera registro em AuditLog e delete
 * vira soft delete (`deletedAt`/`deletedBy`/`deleteReason`) em vez de remoção física; leituras
 * (findFirst/findMany/count/aggregate/groupBy) ganham `where.deletedAt = null` automático.
 */
export const AUDITABLE_MODELS = [
  'Company',
  'Contact',
  'Lead',
  'Activity',
  'CrmPipeline',
  'CrmProduct',
  'CrmDealItem',
  'CrmCommercialDocument',
  'Attachment',
  // DEBT-0056: estes 5 models têm `deletedAt` no schema e código que o preenche
  // (sessionRepository/workflowRepository fazem soft delete em AgentSession/Workflow;
  // CadenceSequence usa active/deletedAt), mas não estavam na lista — leituras
  // devolviam registros "deletados". Derivado do schema.prisma (14 models com
  // deletedAt = 9 originais + estes 5; TimelineEvent entrou depois, ver nota abaixo).
  'Agent',
  'AgentSession',
  'CadenceSequence',
  'CopilotoConversation',
  'Workflow',
  // ONDA3-10-DATA-INTERCEPTORS (handoff 20→11/10, DEM-20261123-001): TimelineEvent tem
  // deletedAt/deletedBy/deleteReason no schema (linhas ~797-799) mas não estava na lista —
  // leituras devolviam eventos soft-deletados (vazamento em portabilidade/erasure LGPD,
  // ver dataSubjectPortability.service.ts) e delete/deleteMany executavam hard delete sem
  // AuditLog. Com a entrada aqui, delete vira soft delete + AuditLog como nos demais.
  // ATENÇÃO: TimelineEvent não tem organizationId próprio — o AuditLog usa o tenantId do
  // requestContext (AuditService.log cai para '' se ausente, nunca quebra).
  'TimelineEvent',
];

export function isAuditableModel(model: string): boolean {
  return AUDITABLE_MODELS.includes(model);
}

/**
 * Campos de soft delete suportados por model, derivados do DMMF do schema (mesma técnica de
 * `tenant-scoping-registry.ts` — `Prisma.dmmf` é metadado estático do client gerado, NÃO
 * instancia PrismaClient/Pool; este módulo continua sem dependência de `pg`/Prometheus).
 *
 * Motivo (ONDA3-10-DATA-INTERCEPTORS, handoff 20→11/12, DEM-20261123-001 — Defeito B): quatro
 * models auditáveis — Agent, AgentSession, CadenceSequence, Workflow — têm APENAS `deletedAt`
 * no schema, sem `deletedBy`/`deleteReason`. O interceptor de delete em prisma.ts escrevia os
 * três campos incondicionalmente → `prisma.<model>.delete/deleteMany` quebrava com "Unknown
 * argument" sempre que alguém os usasse (ex.: fixtures de teste chamam
 * `cadenceSequence.delete/deleteMany` e `agentSession.deleteMany`).
 *
 * Decisão: tolerância por model (escrever só os campos que existem no schema) em vez de
 * fail-fast. Menos arriscada porque (a) o soft delete passa a funcionar de fato nesses models
 * em vez de lançar erro, (b) a trilha de auditoria NÃO se perde — AuditLog continua sendo
 * gravado com beforeState/afterState completos, e (c) não exige mudança de schema (proibida
 * nesta onda — colunas deletedBy/deleteReason nesses 4 models seguem pendentes de decisão do
 * Agente 11/12 + aprovação humana, registrada em handoff formal). Fail-fast foi descartado:
 * manteria um crash latente em caminho de código real sem ganho de segurança — o dado
 * sensível já está protegido por deletedAt + AuditLog + RLS.
 *
 * Model ausente do DMMF (impossível hoje — AUDITABLE_MODELS é validado contra o schema por
 * teste co-localizado) cai no comportamento legado completo, preservando fail-fast ruidoso
 * em vez de escrever silenciosamente menos campos.
 */
const DMMF_MODEL_FIELDS = new Map(
  Prisma.dmmf.datamodel.models.map((m) => [m.name, new Set(m.fields.map((f) => f.name))]),
);

/**
 * Monta o `data` de soft delete (`deletedAt`/`deletedBy`/`deleteReason`) contendo apenas os
 * campos que existem no schema do model. Usado pelos caminhos de delete/deleteMany/cascade
 * de prisma.ts — substituir os literais inline garante que nenhum model auditável escreva
 * campo inexistente.
 */
export function buildSoftDeleteData(
  model: string,
  userId: string | undefined,
  deleteReason: string,
): Record<string, unknown> {
  const fields = DMMF_MODEL_FIELDS.get(model);
  if (!fields) {
    // Comportamento legado: todos os campos (fail-fast se o schema não tiver — não deveria
    // acontecer para models auditáveis, que são validados contra o DMMF em teste).
    return { deletedAt: new Date(), deletedBy: userId, deleteReason };
  }
  const data: Record<string, unknown> = {};
  if (fields.has('deletedAt')) data.deletedAt = new Date();
  if (fields.has('deletedBy')) data.deletedBy = userId;
  if (fields.has('deleteReason')) data.deleteReason = deleteReason;
  return data;
}

/**
 * Injeta `organizationId` do tenant da request em toda escrita (create/createMany/upsert/
 * update/updateMany) dos models de `TENANT_INJECTED_MODELS` — rede de segurança adicional à
 * RLS do Postgres para os models "core" gravados direto pelo client global. Mutação in-place
 * de `args`, exatamente como o bloco inline fazia. No `upsert`, o `update` tem
 * `organizationId` REMOVIDO de propósito (`delete`, não `= undefined`): guarda de segurança
 * multi-tenant — preferimos remover a chave de verdade a confiar em como o Prisma trata um
 * valor undefined neste campo específico.
 */
export function injectTenantIntoWriteArgs(
  args: unknown,
  model: string,
  operation: string,
  tenantId: string | undefined,
): void {
  if (!tenantId || !TENANT_INJECTED_MODELS.includes(model)) return;
  const a = args as Record<string, unknown>;
  if (operation === 'create' || operation === 'createMany') {
    if (a.data) {
      if (Array.isArray(a.data)) {
        a.data = (a.data as Record<string, unknown>[]).map((d) => ({
          ...d,
          organizationId: tenantId,
        }));
      } else {
        const dataObj = a.data as Record<string, unknown>;
        if ('organization' in dataObj && dataObj.organization !== undefined) {
          a.data = { ...dataObj, organization: { connect: { id: tenantId } } };
        } else {
          a.data = { ...dataObj, organizationId: tenantId };
        }
      }
    }
  }
  if (operation === 'upsert') {
    if (a.create) {
      const createObj = a.create as Record<string, unknown>;
      if ('organization' in createObj && createObj.organization !== undefined) {
        a.create = { ...createObj, organization: { connect: { id: tenantId } } };
      } else {
        a.create = { ...createObj, organizationId: tenantId };
      }
    }
    // Evita que o usuário mude o organizationId no update de um upsert
    if (a.update && typeof a.update === 'object' && 'organizationId' in a.update) {
      // `delete` de propósito, não `= undefined`: guarda de segurança multi-tenant —
      // preferimos remover a chave de verdade a confiar em como o Prisma trata um valor
      // undefined neste campo específico.
      // biome-ignore lint/performance/noDelete: ver comentário acima
      delete (a.update as Record<string, unknown>).organizationId;
    }
  }
  if (operation === 'update' || operation === 'updateMany') {
    if (a.data && typeof a.data === 'object' && 'organizationId' in a.data) {
      // `delete` de propósito, não `= undefined`: guarda de segurança multi-tenant —
      // preferimos remover a chave de verdade a confiar em como o Prisma trata um valor
      // undefined neste campo específico.
      // biome-ignore lint/performance/noDelete: ver comentário acima
      delete (a.data as Record<string, unknown>).organizationId;
    }
  }
}

/**
 * Criptografia de credenciais/PII em repouso (write) — campos listados em
 * `ENCRYPTED_MODEL_FIELDS` (src/lib/crypto/encryptedModelFields.ts) são cifrados
 * (AES-256-GCM, ver src/lib/crypto/secretFields.ts) antes de chegar ao banco, de forma
 * transparente para o resto do código.
 *
 * Índice cego de Contact (ver piiIndex.ts): precisa ser calculado ANTES de
 * `encryptSensitiveFields` (que substitui email/phone/whatsapp pelo ciphertext no mesmo
 * objeto `data`) — senão o índice seria computado sobre o ciphertext, não sobre o valor
 * normalizado real, e nunca bateria com uma busca feita a partir do texto puro recebido.
 *
 * `partial: true` (update/updateMany/upsert.update) só inclui no patch o índice do
 * campo que o próprio `data` está tocando — um `update({ data: { name: 'x' } })` que não
 * toca email/phone/whatsapp NÃO PODE apagar o índice já gravado desses campos (senão
 * qualquer edição parcial do contato zeraria a busca exata dele). `partial: false`
 * (create/createMany/upsert.create) sempre grava o conjunto completo, inclusive null
 * para um contato novo sem e-mail/telefone.
 */
export function applyPiiEncryptionToWriteArgs(
  args: unknown,
  model: string,
  operation: string,
): void {
  if (!ENCRYPTED_MODEL_FIELDS[model]) return;
  const a = args as Record<string, unknown>;
  const withContactIndex = (
    d: Record<string, unknown>,
    partial: boolean,
  ): Record<string, unknown> => {
    if (model !== 'Contact') return d;
    const all = computeContactPiiIndexes({
      email: d.email as string | null | undefined,
      phone: d.phone as string | null | undefined,
      whatsapp: d.whatsapp as string | null | undefined,
    });
    if (!partial) return { ...d, ...all };
    const patch: Record<string, unknown> = {};
    if ('email' in d) {
      patch.emailIndex = all.emailIndex;
      patch.emailDomainIndex = all.emailDomainIndex;
    }
    if ('phone' in d) {
      patch.phoneIndex = all.phoneIndex;
      patch.phoneLast8Index = all.phoneLast8Index;
      patch.phoneLast9Index = all.phoneLast9Index;
    }
    if ('whatsapp' in d) {
      patch.whatsappIndex = all.whatsappIndex;
      patch.whatsappLast8Index = all.whatsappLast8Index;
      patch.whatsappLast9Index = all.whatsappLast9Index;
    }
    return { ...d, ...patch };
  };
  if (operation === 'create' && a.data) {
    a.data = encryptSensitiveFields(
      model,
      withContactIndex(a.data as Record<string, unknown>, false),
    );
  } else if ((operation === 'update' || operation === 'updateMany') && a.data) {
    a.data = encryptSensitiveFields(
      model,
      withContactIndex(a.data as Record<string, unknown>, true),
    );
  } else if (operation === 'createMany' && Array.isArray(a.data)) {
    a.data = (a.data as Record<string, unknown>[]).map((d) =>
      encryptSensitiveFields(model, withContactIndex(d, false)),
    );
  } else if (operation === 'upsert') {
    if (a.create)
      a.create = encryptSensitiveFields(
        model,
        withContactIndex(a.create as Record<string, unknown>, false),
      );
    if (a.update)
      a.update = encryptSensitiveFields(
        model,
        withContactIndex(a.update as Record<string, unknown>, true),
      );
  }
}

/**
 * Soft Delete (Read Filtering): models auditáveis nunca devolvem registros com
 * `deletedAt` preenchido em leituras. Mutação in-place de `args.where`.
 */
export function applySoftDeleteReadFilter(args: unknown, model: string, operation: string): void {
  if (!isAuditableModel(model)) return;
  if (
    !['findFirst', 'findFirstOrThrow', 'findMany', 'count', 'aggregate', 'groupBy'].includes(
      operation,
    )
  ) {
    return;
  }
  const a = args as Record<string, unknown>;
  a.where = { ...(a.where as Record<string, unknown>), deletedAt: null };
}

/**
 * Injeta `deletedAt: true` no `select` de `findUnique` ou `findUniqueOrThrow` quando um `select`
 * parcial foi fornecido pelo chamador mas omitiu `deletedAt`. Retorna `true` se a injeção ocorreu,
 * para que a camada consumidora possa remover o campo injetado caso o registro esteja vivo.
 */
export function injectSoftDeleteSelect(args: unknown, model: string, operation: string): boolean {
  if (!isAuditableModel(model)) return false;
  if (operation !== 'findUnique' && operation !== 'findUniqueOrThrow') return false;
  const a = args as Record<string, unknown> | undefined;
  if (a && typeof a === 'object' && a.select && typeof a.select === 'object') {
    const selectObj = a.select as Record<string, unknown>;
    if (!selectObj.deletedAt) {
      selectObj.deletedAt = true;
      return true;
    }
  }
  return false;
}

/**
 * Trata o resultado de findUnique / findUniqueOrThrow em models auditáveis com soft delete.
 * - Se o registro tem `deletedAt != null`: findUnique retorna null, findUniqueOrThrow lança P2025.
 * - Se o registro está vivo e `injectedDeletedAt` é true, remove a propriedade `deletedAt`
 *   injetada para respeitar o shape estrito solicitado pelo chamador.
 */
export function handleSoftDeleteResult<T>(
  result: T,
  operation: string,
  isAuditable: boolean,
  injectedDeletedAt: boolean,
  knownRequestErrorFactory?: (message: string, code: string) => Error,
): T | null {
  if (isAuditable && (operation === 'findUnique' || operation === 'findUniqueOrThrow')) {
    if (result && (result as Record<string, unknown>).deletedAt != null) {
      if (operation === 'findUniqueOrThrow') {
        if (knownRequestErrorFactory) {
          throw knownRequestErrorFactory(
            'An operation failed because it depends on one or more records that were required but not found.',
            'P2025',
          );
        }
        const err = new Error(
          'An operation failed because it depends on one or more records that were required but not found.',
        ) as Error & { code: string };
        err.name = 'PrismaClientKnownRequestError';
        err.code = 'P2025';
        throw err;
      }
      return null;
    }
    if (result && injectedDeletedAt) {
      // biome-ignore lint/performance/noDelete: remove campo injetado para respeitar o shape do select pedido
      delete (result as Record<string, unknown>).deletedAt;
    }
  }
  return result;
}

const CONTACT_PII_FIELDS = ['email', 'phone', 'whatsapp'] as const;
const NESTED_CONTACT_PII_MAX_DEPTH = 6;

/**
 * Decifra `email`/`phone`/`whatsapp` (ver `ENCRYPTED_MODEL_FIELDS.Contact` em
 * `src/lib/crypto/piiFields.ts`) em QUALQUER profundidade de um resultado do Prisma, não só
 * no nível do model da própria operação. `decryptSensitiveResult` só decifra quando Contact
 * é o MODEL da operação (`prisma.contact.findMany(...)`) — uma query de outro model que traz
 * Contact junto via `include`/`select` aninhado (ex.: `prisma.lead.findFirst({ include: {
 * contact: true } })`) nunca passa por ali, e o e-mail/telefone/whatsapp do contato voltariam
 * como ciphertext cru para quem espera texto puro.
 *
 * Em vez de mapear cada relação que aponta pra Contact (frágil — quebra de novo a cada
 * relação nova), decifra POR FORMA: qualquer valor de string em `email`/`phone`/`whatsapp`,
 * em qualquer profundidade do resultado, que comece com o prefixo versionado `enc:v1:`
 * (`decryptField` já trata qualquer outro valor como texto legado/sem cifra e devolve sem
 * alteração) — idempotente mesmo quando já decifrado pelo passo de decrypt do model.
 * Muda os objetos em memória mesmo (mesmo padrão dos outros passos desta extensão) — o
 * resultado de uma query do Prisma não é reutilizado por mais ninguém depois de sair daqui.
 */
export function decryptNestedContactPii(value: unknown, depth = 0): unknown {
  if (depth > NESTED_CONTACT_PII_MAX_DEPTH || value === null || value === undefined) return value;
  if (value instanceof Date) return value;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      value[i] = decryptNestedContactPii(value[i], depth + 1);
    }
    return value;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id : undefined;
    for (const field of CONTACT_PII_FIELDS) {
      const v = obj[field];
      if (typeof v === 'string' && v.startsWith('enc:v1:')) {
        // tryDecryptField isola a falha a ESTE campo/registro em vez de derrubar toda a query
        // (ver secretFields.ts) — incidente real de produção corrigido nesta rodada de
        // finalização: um único Contact com PII indecifrável quebrava qualquer listagem de
        // leads que o incluísse via relação aninhada.
        obj[field] = tryDecryptField(v, { model: 'Contact', field, id });
      }
    }
    for (const key of Object.keys(obj)) {
      const v = obj[key];
      if (v && typeof v === 'object') decryptNestedContactPii(v, depth + 1);
    }
    return obj;
  }
  return value;
}

// ---------------------------------------------------------------------------
// Item 34b — índice cego de Session (Pietro 11 / Nera 96 / Vera 12).
// Desenho: ITEM34B-PIETRO-DESENHO.md §4. Escrita grava tokenHash (HMAC) + token cifrado
// (enc:v1:), nunca claro. Leitura/mutação por where.token é reescrita para tokenHash com
// perna legada (token em claro, tokenHash NULL) durante a janela de fallback+backfill —
// cada casamento pela perna legada conta como fallback hit (termômetro da janela; critério
// de remoção: pendentes=0 e hits=0 por 48h, teto 7 dias; resíduo revogado, decisão 007).
// Resultado devolvido ao Better Auth: token decifrado, tokenHash removido (hash nunca vaza
// para resposta/cookie/cliente). Deploy B (PR da M2) remove a perna legada.
// ---------------------------------------------------------------------------

let sessionLegacyFallbackHits = 0;

/** Contador em memória de fallback hits desde o boot (sem token/hash — só o número). */
export function getSessionLegacyFallbackHits(): number {
  return sessionLegacyFallbackHits;
}

export function _resetSessionLegacyFallbackHitsForTests(): void {
  sessionLegacyFallbackHits = 0;
}

function recordSessionLegacyFallbackHit(operation: string, count: number): void {
  if (count <= 0) return;
  sessionLegacyFallbackHits += count;
  // Log estruturado é o canal base do alerta da janela; e-mail configurável por
  // AUTH_TOKEN_ALERT_EMAIL e Central de Notificações são camada operacional (sem e-mail
  // pessoal hardcoded aqui). Nunca token/hash/identifier neste log.
  logger.warn(
    { operation, fallbackHits: count, fallbackHitsTotal: sessionLegacyFallbackHits },
    '[authTokenIndex] sessão legada casou pela perna de fallback (token em claro) — janela 34b ainda aberta',
  );
}

export interface SessionTokenInterceptInfo {
  /** where tinha token: resultado de leitura pode contar hits pela linha retornada. */
  countLegacyFromResult: boolean;
  /** Pré-leitura escopada (update/delete): where só da perna legada, p/ contar antes de mutar. */
  legacyPreReadWhere: Record<string, unknown> | null;
}

const SESSION_WRITE_OPS = [
  'create',
  'createMany',
  'createManyAndReturn',
  'upsert',
  'update',
  'updateMany',
];
const SESSION_WHERE_OPS = [
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'delete',
  'deleteMany',
  'upsert',
];
const SESSION_MUTATION_OPS = ['update', 'updateMany', 'delete', 'deleteMany'];
// Operações cujo resultado não traz linhas p/ contar hit (count/aggregate/groupBy) ou cujo
// resultado já vem pós-escrita (upsert): hit legado é contado por pré-leitura escopada,
// igual update/delete (ressalva Nera R3).
const SESSION_PREREAD_OPS = [...SESSION_MUTATION_OPS, 'count', 'aggregate', 'groupBy', 'upsert'];

function encryptSessionWriteData(d: Record<string, unknown>): Record<string, unknown> {
  // Forma direta (create) e forma { set: valor } (update/upsert/updateMany — ressalva
  // Nera R2: { set } escapava e gravava em claro).
  const raw =
    typeof d.token === 'string'
      ? d.token
      : d.token &&
          typeof d.token === 'object' &&
          !Array.isArray(d.token) &&
          typeof (d.token as Record<string, unknown>).set === 'string'
        ? ((d.token as Record<string, unknown>).set as string)
        : null;
  if (raw === null) return d;
  // Já cifrado (ex.: reescrita interna) não re-cifra nem re-hasheia sobre ciphertext.
  if (raw.startsWith('enc:v1:')) return d;
  const token = typeof d.token === 'string' ? encryptField(raw) : { set: encryptField(raw) };
  return { ...d, tokenHash: sessionTokenHash(raw), token };
}

/**
 * Nested writes de Session via User (`sessions: { create/createMany/connectOrCreate/
 * upsert/update/updateMany/delete/deleteMany }`): a operação é do model User, então o
 * caminho model==='Session' nunca dispara — sem isto, token aninhado gravaria em claro
 * (ressalva Nera R2; nenhum chamador hoje, fail-closed mesmo assim). Where único aninhado
 * (connect/set/update.where/connectOrCreate.where/upsert.where) com token falha explícito,
 * mesmo motivo do findUnique (R1); where não-único (updateMany/deleteMany) é reescrito.
 */
function applyNestedSessionWrites(node: unknown, depth = 0): void {
  if (depth > 6 || !node || typeof node !== 'object' || Array.isArray(node)) return;
  const obj = node as Record<string, unknown>;
  for (const [key, value] of Object.entries(obj)) {
    if (key !== 'sessions' || !value || typeof value !== 'object' || Array.isArray(value)) {
      applyNestedSessionWrites(value, depth + 1);
      continue;
    }
    const rel = value as Record<string, unknown>;
    const asList = (v: unknown) => (Array.isArray(v) ? v : [v]);
    const encryptEach = (v: unknown) => {
      for (const item of asList(v)) {
        if (item && typeof item === 'object') {
          Object.assign(
            item as Record<string, unknown>,
            encryptSessionWriteData(item as Record<string, unknown>),
          );
        }
      }
    };
    const rejectUniqueTokenWhere = (where: unknown, form: string) => {
      if (where && hasTokenCondition(where)) {
        throw new Error(
          `Item 34b: sessions.${form}.where.token não é suportado (where único perde o campo único na reescrita p/ tokenHash) — localize a sessão com findFirst por token e use o id.`,
        );
      }
    };
    if (rel.create) encryptEach(rel.create);
    if (rel.createMany && typeof rel.createMany === 'object') {
      const cm = rel.createMany as Record<string, unknown>;
      if (Array.isArray(cm.data))
        cm.data = cm.data.map((d) => encryptSessionWriteData(d as Record<string, unknown>));
    }
    for (const form of ['connectOrCreate', 'upsert'] as const) {
      if (!rel[form]) continue;
      for (const item of asList(rel[form])) {
        if (!item || typeof item !== 'object') continue;
        const it = item as Record<string, unknown>;
        rejectUniqueTokenWhere(it.where, form);
        if (it.create) it.create = encryptSessionWriteData(it.create as Record<string, unknown>);
        if (it.update) it.update = encryptSessionWriteData(it.update as Record<string, unknown>);
      }
    }
    if (rel.update) {
      for (const item of asList(rel.update)) {
        if (!item || typeof item !== 'object') continue;
        const it = item as Record<string, unknown>;
        rejectUniqueTokenWhere(it.where, 'update');
        if (it.data) it.data = encryptSessionWriteData(it.data as Record<string, unknown>);
      }
    }
    for (const form of ['updateMany', 'deleteMany'] as const) {
      if (!rel[form]) continue;
      for (const item of asList(rel[form])) {
        if (!item || typeof item !== 'object') continue;
        const it = item as Record<string, unknown>;
        if (it.where) it.where = rewriteSessionWhere(it.where).where;
        if (it.data) it.data = encryptSessionWriteData(it.data as Record<string, unknown>);
      }
    }
    for (const form of ['connect', 'set', 'disconnect', 'delete'] as const) {
      if (rel[form]) rejectUniqueTokenWhere(rel[form], form);
    }
  }
}

/**
 * Reescreve uma condição `token: <cond>` para a forma dual. Retorna null se a forma não é
 * reconhecida (contains/startsWith etc. sobre token não têm sentido pós-cifra e não são
 * usados pelo Better Auth — falhar alto é melhor que vazar busca em claro silenciosa).
 */
function rewriteTokenCondition(cond: unknown, legacyOnly = false): Record<string, unknown> {
  const eq = (value: string) =>
    legacyOnly
      ? { token: value, tokenHash: null }
      : {
          OR: [
            { tokenHash: { in: sessionTokenHashCandidates(value) } },
            { token: value, tokenHash: null },
          ],
        };
  if (typeof cond === 'string') return eq(cond);
  if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
    const c = cond as Record<string, unknown>;
    const keys = Object.keys(c);
    if (keys.length === 1 && typeof c.equals === 'string') return eq(c.equals);
    if (keys.length === 1 && Array.isArray(c.in)) {
      const values = c.in.filter((v): v is string => typeof v === 'string');
      if (legacyOnly) return { token: { in: values }, tokenHash: null };
      return {
        OR: [
          { tokenHash: { in: values.flatMap((v) => sessionTokenHashCandidates(v)) } },
          { token: { in: values }, tokenHash: null },
        ],
      };
    }
    if (keys.length === 1 && typeof c.not === 'string') {
      // NOT(token = v): exclui hash atual/anterior E legado em claro do mesmo valor.
      return {
        NOT: {
          OR: [
            { tokenHash: { in: sessionTokenHashCandidates(c.not) } },
            { token: c.not, tokenHash: null },
          ],
        },
      };
    }
    if (keys.length === 1 && Array.isArray(c.notIn)) {
      const values = c.notIn.filter((v): v is string => typeof v === 'string');
      return {
        NOT: {
          OR: [
            { tokenHash: { in: values.flatMap((v) => sessionTokenHashCandidates(v)) } },
            { token: { in: values }, tokenHash: null },
          ],
        },
      };
    }
  }
  throw new Error(
    'Item 34b: condição where.token não suportada no interceptor de Session — busca por token só via equals/in/not/notIn (hash + fallback legado).',
  );
}

/**
 * Coleta valores de token em condição POSITIVA (equals/in fora de NOT) — hit legado é
 * linha casada pela perna legada em igualdade/in positiva; token sob NOT/not/notIn é
 * exclusão, nunca hit (ressalva Nera R4).
 */
function collectTokenValues(where: unknown, out: string[], positive = true): void {
  if (!where || typeof where !== 'object' || Array.isArray(where)) return;
  const w = where as Record<string, unknown>;
  for (const [key, value] of Object.entries(w)) {
    if (key === 'token' && positive) {
      if (typeof value === 'string') out.push(value);
      else if (value && typeof value === 'object') {
        const c = value as Record<string, unknown>;
        if (typeof c.equals === 'string') out.push(c.equals);
        if (Array.isArray(c.in)) {
          for (const v of c.in) if (typeof v === 'string') out.push(v);
        }
      }
    } else if (key === 'AND' || key === 'OR' || key === 'NOT') {
      const list = Array.isArray(value) ? value : [value];
      for (const item of list) collectTokenValues(item, out, key === 'NOT' ? !positive : positive);
    }
  }
}

/** Where contém qualquer condição token (positiva ou negativa), recursivo AND/OR/NOT. */
function hasTokenCondition(where: unknown): boolean {
  if (!where || typeof where !== 'object' || Array.isArray(where)) return false;
  const w = where as Record<string, unknown>;
  for (const [key, value] of Object.entries(w)) {
    if (key === 'token') return true;
    if (key === 'AND' || key === 'OR' || key === 'NOT') {
      const list = Array.isArray(value) ? value : [value];
      if (list.some((item) => hasTokenCondition(item))) return true;
    }
  }
  return false;
}

function rewriteSessionWhere(
  where: unknown,
  legacyOnly = false,
): { where: unknown; hadToken: boolean } {
  if (!where || typeof where !== 'object' || Array.isArray(where)) {
    return { where, hadToken: false };
  }
  const w = where as Record<string, unknown>;
  let hadToken = false;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(w)) {
    if (key === 'token') {
      hadToken = true;
      const rewritten = rewriteTokenCondition(value, legacyOnly);
      // Mescla a forma dual no nível atual via AND implícito do Prisma.
      const existingAnd = Array.isArray(out.AND) ? [...(out.AND as unknown[])] : [];
      existingAnd.push(rewritten);
      out.AND = existingAnd;
    } else if (key === 'AND' || key === 'OR' || key === 'NOT') {
      const list = Array.isArray(value) ? value : [value];
      const rewrittenList = list.map((item) => {
        const r = rewriteSessionWhere(item, legacyOnly);
        if (r.hadToken) hadToken = true;
        return r.where;
      });
      out[key] = Array.isArray(value) ? rewrittenList : rewrittenList[0];
    } else {
      out[key] = value;
    }
  }
  return { where: out, hadToken };
}

/**
 * Aplica escrita cifrada+hash e reescrita de where.token para model Session. Mutação
 * in-place de args (padrão deste módulo). Retorna info p/ contagem de fallback em prisma.ts.
 */
export function applySessionTokenToArgs(
  args: unknown,
  model: string,
  operation: string,
): SessionTokenInterceptInfo {
  const info: SessionTokenInterceptInfo = {
    countLegacyFromResult: false,
    legacyPreReadWhere: null,
  };
  if (!args || typeof args !== 'object') return info;
  const a = args as Record<string, unknown>;
  if (model === 'User') {
    // Nested write de Session não dispara operação Session — tratar aqui (R2).
    if (SESSION_WRITE_OPS.includes(operation)) applyNestedSessionWrites(a);
    return info;
  }
  if (model !== 'Session') return info;

  // R1: findUnique reescrito perderia o campo único (token vira OR hash/legado) e o
  // Prisma rejeitaria — fail-closed explícito em vez de erro obscuro/surpresa futura.
  // Nenhum chamador hoje; findUnique por id segue intacto.
  if (
    (operation === 'findUnique' || operation === 'findUniqueOrThrow') &&
    a.where &&
    hasTokenCondition(a.where)
  ) {
    throw new Error(
      'Item 34b: findUnique/findUniqueOrThrow de Session por where.token não é suportado (reescrita p/ tokenHash perde o campo único) — use findFirst/findFirstOrThrow por token.',
    );
  }

  if (SESSION_WRITE_OPS.includes(operation)) {
    if (
      (operation === 'createMany' || operation === 'createManyAndReturn') &&
      Array.isArray(a.data)
    ) {
      a.data = (a.data as Record<string, unknown>[]).map(encryptSessionWriteData);
    } else if (operation === 'upsert') {
      if (a.create) a.create = encryptSessionWriteData(a.create as Record<string, unknown>);
      if (a.update) a.update = encryptSessionWriteData(a.update as Record<string, unknown>);
    } else if (a.data && typeof a.data === 'object' && !Array.isArray(a.data)) {
      // update sem data.token (refresh expiresAt/updatedAt) não toca token/tokenHash.
      a.data = encryptSessionWriteData(a.data as Record<string, unknown>);
    }
  }

  // Select parcial do Better Auth pede `token` mas desconhece `tokenHash`: sem injetar a
  // coluna, o resultado viria com ciphertext e sem marcador p/ decifrar/contar legado.
  // Injeta tokenHash no select (processSessionTokenResult remove antes de devolver).
  const injectTokenHashSelect = (node: unknown, inSessionScope: boolean): void => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    const obj = node as Record<string, unknown>;
    if (
      inSessionScope &&
      obj.select &&
      typeof obj.select === 'object' &&
      !Array.isArray(obj.select)
    ) {
      const sel = obj.select as Record<string, unknown>;
      if (sel.token === true && sel.tokenHash !== true) sel.tokenHash = true;
    }
    for (const [key, value] of Object.entries(obj)) {
      injectTokenHashSelect(value, inSessionScope || key === 'session' || key === 'sessions');
    }
  };
  injectTokenHashSelect(a, model === 'Session');

  if (SESSION_WHERE_OPS.includes(operation) && a.where) {
    const tokenValues: string[] = [];
    collectTokenValues(a.where, tokenValues);
    const rewritten = rewriteSessionWhere(a.where);
    if (rewritten.hadToken) {
      // Pré-leitura: mesmo where original com a perna positiva reduzida ao legado
      // (escopada aos demais filtros; exclusões NOT/notIn mantidas na forma dual).
      const legacyWhere = rewriteSessionWhere(a.where, true).where as Record<string, unknown>;
      a.where = rewritten.where;
      // Hit só existe com condição positiva (R4); leitura conta pela linha retornada,
      // mutação/count/aggregate/groupBy/upsert contam por pré-leitura (R3).
      info.countLegacyFromResult =
        tokenValues.length > 0 && !SESSION_PREREAD_OPS.includes(operation);
      if (SESSION_PREREAD_OPS.includes(operation) && tokenValues.length > 0) {
        // Contagem aproximada sob corrida com o backfill — declarado no desenho;
        // critério de 48h sem hits absorve a aproximação.
        info.legacyPreReadWhere = legacyWhere;
      }
    }
  }
  return info;
}

/** Registra hits vindos de pré-leitura de mutação (chamado por prisma.ts). */
export function recordSessionLegacyPreReadHits(operation: string, count: number): void {
  recordSessionLegacyFallbackHit(operation, count);
}

const SESSION_RESULT_MAX_DEPTH = 6;

/**
 * Pós-processa resultado: decifra `token` e remove `tokenHash` em qualquer objeto com
 * forma de Session (token+tokenHash presentes), incluindo aninhado (join user/session).
 * Conta fallback hit quando a leitura foi por token e a linha casada é legada
 * (tokenHash null antes do strip).
 */
export function processSessionTokenResult<T>(
  result: T,
  model: string,
  operation: string,
  info: SessionTokenInterceptInfo,
): T {
  let legacyHits = 0;
  const walk = (value: unknown, depth: number): void => {
    if (depth > SESSION_RESULT_MAX_DEPTH || value === null || value === undefined) return;
    if (value instanceof Date) return;
    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1);
      return;
    }
    if (typeof value !== 'object') return;
    const obj = value as Record<string, unknown>;
    if ('tokenHash' in obj) {
      // Strip SEMPRE (R5): select só de tokenHash ou aninhado sem token também não vaza.
      if (typeof obj.token === 'string') {
        if (obj.tokenHash === null && info.countLegacyFromResult) legacyHits += 1;
        obj.token = tryDecryptField(obj.token, {
          model: 'Session',
          field: 'token',
          id: typeof obj.id === 'string' ? obj.id : undefined,
        });
      }
      // biome-ignore lint/performance/noDelete: tokenHash nunca sai do interceptor
      delete obj.tokenHash;
    }
    for (const v of Object.values(obj)) {
      if (v && typeof v === 'object') walk(v, depth + 1);
    }
  };
  // Só varre quando a operação é Session ou pode trazer sessão aninhada (User).
  if (model === 'Session' || model === 'User') walk(result, 0);
  recordSessionLegacyFallbackHit(operation, legacyHits);
  return result;
}
