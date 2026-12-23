import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { requestContext } from '../../lib/async-context.js';
import { fromPrismaAutomationAction, toPrismaAutomationTrigger } from '../../lib/enumMap.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { recordDeadLetter } from '../../lib/queue/deadLetter.js';
import { assertSafeOutboundUrl } from '../../lib/security/ssrfGuard.js';
import { assertLeadInTenant } from '../../lib/tenantFkGuard.js';
import {
  type NotificationKind,
  notificationService,
} from '../notifications/notification.service.js';
import type {
  CadenceActionConfig,
  ExtendedAutomationAction,
  ExtendedAutomationTrigger,
  UpdateCustomFieldActionConfig,
  WebhookActionConfig,
} from './automation.types.js';
import { automationHistoryService } from './automation-history.service.js';
import {
  buildTriggerIdempotencyKey,
  claimAutomationTrigger,
} from './automation-idempotency.service.js';
import { cadenceIntegrationService } from './cadenceIntegration.service.js';

export type AutomationTrigger = ExtendedAutomationTrigger;
export type AutomationActionType = ExtendedAutomationAction;

/**
 * Contexto do evento que disparou o motor. As chaves viram tanto critério de condição quanto
 * variáveis de template no texto da ação.
 */
export interface AutomationEvent {
  organizationId: string;
  trigger: AutomationTrigger;
  /** Entidade de origem, para a notificação conseguir levar de volta a ela. */
  entity: 'Lead' | 'Activity' | 'Company' | 'Contact' | 'Deal';
  entityId: string;
  /** Campos comparáveis nas condições: status, owner, temperature, type… */
  data: Record<string, unknown>;
}

interface NotifyConfig {
  title?: string;
  body?: string;
  kind?: NotificationKind;
  /**
   * Canal do aviso. `in_app` (padrão, comportamento original) cria só a notificação interna do
   * sino. `email` ENVIA de verdade um e-mail via SMTP (`sendEmail`) para `to`, além de continuar
   * criando a notificação interna — ação de alto impacto (ação externa), mas pré-autorizada no
   * momento em que um humano configurou a regra (mesmo raciocínio já aplicado à ação "Ligar via
   * SDR de Voz": a automação é a confirmação humana, dada uma vez na criação da regra, não a cada
   * disparo — diferente de uma ferramenta do Hub de IA decidindo agir sozinha em tempo real).
   */
  channel?: 'in_app' | 'email';
  /** Obrigatório quando `channel === 'email'`. Suporta `{{campo}}` do evento via renderTemplate. */
  to?: string;
}

interface CreateActivityConfig {
  type?: string;
  owner?: string;
  /** Dias a partir de hoje para a atividade nascer agendada. */
  dueInDays?: number;
  observations?: string;
}

/**
 * Substitui `{{campo}}` pelos valores do evento.
 * Placeholder sem valor correspondente é removido, para não vazar `{{status}}` cru na interface.
 */
export function renderTemplate(template: string, data: Record<string, unknown>): string {
  return template
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => {
      const value = data[key];
      return value == null ? '' : String(value);
    })
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** As quatro chaves de operador numérico aceitas num valor de condição (ver `isConditionOperator`). */
const CONDITION_OPERATOR_KEYS = ['gte', 'lte', 'gt', 'lt'] as const;
type ConditionOperatorKey = (typeof CONDITION_OPERATOR_KEYS)[number];
type ConditionOperator = Record<ConditionOperatorKey, number>;

/**
 * Reconhece o formato `{ gte: 3 }` (e variantes `lte`/`gt`/`lt`) usado pelas regras de estagnação
 * (ex.: "Negócio parado há X dias", "Proposta enviada sem resposta há X dias" — ver
 * `stagnation-scanner.service.ts`). Nunca colide com uma condição de igualdade legada: o formulário
 * de automações sempre grava valores de condição como string simples, então um objeto com
 * exatamente uma das quatro chaves acima só pode ter vindo de uma regra de operador numérico.
 */
function isConditionOperator(value: unknown): value is ConditionOperator {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value as Record<string, unknown>);
  if (keys.length !== 1) return false;
  const [key] = keys as [string];
  if (!CONDITION_OPERATOR_KEYS.includes(key as ConditionOperatorKey)) return false;
  return typeof (value as Record<string, unknown>)[key] === 'number';
}

/**
 * Decide se a regra se aplica ao evento.
 *
 * Duas formas de condição, por chave:
 * - igualdade simples (`{ "status": "Proposta Enviada" }`) — comparada como string, para o JSON do
 *   banco não divergir de enums e números;
 * - operador numérico (`{ "daysSinceLastInteraction": { "gte": 3 } }`) — usado pelas regras de
 *   estagnação disparadas por varredura periódica, nunca por um evento em tempo real (que não
 *   preenche esses campos derivados em `data`, então a condição falha naturalmente e a regra não
 *   dispara duas vezes por engano).
 *
 * Todas as chaves da condição precisam bater (AND implícito).
 */
export function matchesConditions(conditions: unknown, data: Record<string, unknown>): boolean {
  if (conditions == null) return true;
  // Fail-closed (G5): condição malformada (número, string, array, boolean) vinda de dado
  // legado/corrompido NUNCA dispara a ação — antes retornava true e a regra executava sem filtro.
  // Fail-closed: condição malformada (string/número/array gravados por importação ou
  // edição manual) NÃO é "sem filtro" — disparar ação externa por config inválida é
  // pior do que não disparar e deixar a regra visível para correção.
  if (typeof conditions !== 'object' || Array.isArray(conditions)) return false;
  if (typeof conditions !== 'object' || Array.isArray(conditions)) return true;

  const entries = Object.entries(conditions as Record<string, unknown>);
  // Objeto vazio significa "sem filtro", não "nunca casa".
  if (entries.length === 0) return true;

  return entries.every(([key, expected]) => {
    if (expected == null || expected === '') return true;

    if (isConditionOperator(expected)) {
      const actual = data[key];
      if (actual == null) return false;
      const actualNum = typeof actual === 'number' ? actual : Number(actual);
      if (Number.isNaN(actualNum)) return false;

      const [operator] = Object.keys(expected) as [ConditionOperatorKey];
      const threshold = expected[operator];
      if (operator === 'gte') return actualNum >= threshold;
      if (operator === 'lte') return actualNum <= threshold;
      if (operator === 'gt') return actualNum > threshold;
      return actualNum < threshold; // 'lt'
    }

    const actual = data[key];
    return actual != null && String(actual) === String(expected);
  });
}

/**
 * Erro de configuração/validação da própria regra (destinatário ausente, lead não vinculado ao
 * evento, ação desconhecida, SMTP não configurado…): o problema está no dado ou na config, não numa
 * falha transitória de rede/serviço externo. Repetir não muda o resultado, então este tipo de erro
 * NUNCA entra no retry de `runActionWithRetry` — evita esperar (e acumular backoff) por um erro que
 * vai se repetir de forma idêntica em toda tentativa.
 */
export class PermanentAutomationError extends Error {}

/** Tentativas totais por ação (1 original + 2 retries). Mesma ordem de grandeza do retry de IA já
 *  existente (`src/lib/ai/gateway/retry.ts`), mas com política de classificação própria do domínio
 *  de automações (ver `PermanentAutomationError`) — não reaproveitado diretamente porque aquele
 *  helper classifica erro por padrão de mensagem HTTP (429/5xx) específico de provedor de IA, que
 *  não se aplica às ações deste motor (DB write, SMTP, chamada de voz). */
export const MAX_ACTION_ATTEMPTS = 3;
export const ACTION_RETRY_BASE_DELAY_MS = 500;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type RunActionWithRetryResult =
  | { success: true; attempts: number }
  | { success: false; attempts: number; error: unknown };

/**
 * Estado compartilhado entre as tentativas de UMA MESMA execução de ação (não sobrevive além de
 * `runActionWithRetry`). Existe porque uma ação pode ter uma etapa não-idempotente (criar a
 * notificação in-app) seguida de uma etapa que pode falhar de forma transitória (enviar o e-mail).
 * Sem isso, retry por falha do e-mail recriaria a notificação in-app a cada tentativa.
 */
interface ActionAttemptState {
  /** "Notificar equipe": true assim que a notificação in-app é criada — nunca recriar num retry
   *  motivado só pela falha do e-mail que vem depois. */
  inAppNotificationCreated?: boolean;
}

/**
 * Cadeia de automações em execução no fluxo assíncrono atual. Uma ação que dispara outro evento
 * (ex.: criar atividade → `Atividade_Concluida`) reentra em `handle()` dentro deste mesmo
 * contexto; se a mesma automação reaparecer na cadeia, é um ciclo A→B→A e a 2ª execução é abortada.
 */
const automationChain = new AsyncLocalStorage<readonly string[]>();

export class AutomationEngine {
  /**
   * Roda todas as automações ativas que casam com o evento.
   *
   * Nunca lança: automação é efeito colateral do fluxo principal. Uma regra mal configurada não
   * pode impedir que o lead seja salvo. Cada execução, inclusive falhas, ganha trilha persistente
   * no AuditLog com correlationId e dados sanitizados.
   */
  async handle(event: AutomationEvent): Promise<number> {
    const store = requestContext.getStore();

    // Um evento nunca pode trocar silenciosamente o tenant de uma request já autenticada.
    if (store?.tenantId && store.tenantId !== event.organizationId) {
      logger.error(
        {
          contextTenantId: store.tenantId,
          eventTenantId: event.organizationId,
          trigger: event.trigger,
          entityId: event.entityId,
        },
        'Automação recusada por divergência de tenant',
      );
      return 0;
    }

    // Workers e consumidores de fila podem disparar o motor sem AsyncLocalStorage prévio.
    // Nesse caso o próprio evento carrega o tenant e passa a ser o contexto RLS desta execução.
    if (!store?.tenantId) {
      return requestContext.run(
        {
          tenantId: event.organizationId,
          userId: store?.userId,
          role: store?.role,
        },
        () => this.handleScoped(event),
      );
    }

    return this.handleScoped(event);
  }

  private async handleScoped(event: AutomationEvent): Promise<number> {
    let executed = 0;
    try {
      const prismaTrigger = toPrismaAutomationTrigger(event.trigger as any);
      const isStandardTrigger = [
        'Lead_Criado',
        'Lead_Mudou_Status',
        'Atividade_Concluida',
        'Lead_Estagnado',
      ].includes(prismaTrigger);

      const automations = isStandardTrigger
        ? await prisma.automation.findMany({
            where: {
              organizationId: event.organizationId,
              enabled: true,
              trigger: prismaTrigger as never,
            },
          })
        : [];

      for (const automation of automations) {
        if (!matchesConditions(automation.conditions, event.data)) continue;

        const correlationId = randomUUID();
        const action = fromPrismaAutomationAction(automation.action);

        const chain = automationChain.getStore() ?? [];
        if (chain.includes(automation.id)) {
          logger.error(
            {
              automationId: automation.id,
              name: automation.name,
              correlationId,
              chain: [...chain, automation.id],
              entityId: event.entityId,
            },
            'Ciclo de automação detectado (A→B→A): execução abortada na 2ª iteração.',
          );
          await this.recordSkipHistory(automation, action, event, correlationId, {
            status: 'skipped_cycle',
            reason: `ciclo de automação detectado: ${[...chain, automation.id].join('→')}`,
          });
          continue;
        }

        // Kill-switch: o lote é snapshot `enabled: true` executado em sequência
        // (ações anteriores podem levar segundos/minutos com retry/webhook).
        // Sem reler a regra na vez dela, desativar/excluir durante o lote não
        // impedia a ação (e-mail/webhook/ligação) de disparar pelo snapshot.
        // Releitura tenant-scoped antes de circuit/rate/claim: pular aqui não
        // consome claim nem cota. Falha da releitura é fail-closed pelo mesmo
        // motivo — sem provar que a regra segue ativa, não executa.
        let revalidatedUpdatedAt = automation.updatedAt;
        const revalidation = await this.revalidateAutomationStillActive(
          automation.id,
          event.organizationId,
          prismaTrigger,
          'lote',
        );
        if (!revalidation.active) {
          if (revalidation.error) {
            logger.error(
              {
                err: revalidation.error,
                automationId: automation.id,
                organizationId: event.organizationId,
              },
              'Falha ao revalidar automação ativa; ação não executada por segurança.',
            );
          } else {
            logger.warn(
              {
                automationId: automation.id,
                name: automation.name,
                organizationId: event.organizationId,
                correlationId,
              },
              'Automação desativada/excluída após o carregamento do lote; ação não executada.',
            );
          }
          await this.recordSkipHistory(automation, action, event, correlationId, {
            status: 'skipped_disabled',
            reason: revalidation.reason,
          });
          continue;
        }
        revalidatedUpdatedAt = revalidation.updatedAt;

        // Circuit-breaker distribuído por tenant+regra, checado ANTES do rate-limit e do
        // claim: pular não consome claim nem cota da janela.
        const circuit = await checkAutomationCircuit({
          organizationId: event.organizationId,
          automationId: automation.id,
        });
        if (circuit.open) {
          logger.warn(
            {
              automationId: automation.id,
              name: automation.name,
              organizationId: event.organizationId,
              correlationId,
              failures: circuit.failures,
              source: circuit.source,
            },
            'Automação pulada: circuit-breaker aberto após falhas consecutivas.',
          );
          await this.recordSkipHistory(automation, action, event, correlationId, {
            status: 'skipped_circuit_open',
            reason: `circuit-breaker aberto após ${circuit.failures} falhas consecutivas (${circuit.source})`,
          });
          continue;
        }

        // Rate-limit por tenant+regra (G4): bound de volume de execuções na janela, checado
        // ANTES do claim de idempotência e da ação — excesso pula sem executar e sem
        // consumir o claim, então o mesmo evento pode executar na janela seguinte.
        const rateLimit = await checkAutomationRateLimit({
          organizationId: event.organizationId,
          automationId: automation.id,
          // Membro = correlationId: vaga reconstruível após restart a partir
          // do descritor durável de cleanup diferido.
          memberId: correlationId,
        });
        if (!rateLimit.allowed) {
          // Probe half-open barrado aqui não executou: libera para o próximo evento.
          if (circuit.probe) {
            await releaseAutomationCircuitProbe(
              { organizationId: event.organizationId, automationId: automation.id },
              circuit.probeUntil,
            );
          }
          logger.warn(
            {
              automationId: automation.id,
              name: automation.name,
              organizationId: event.organizationId,
              correlationId,
              entityId: event.entityId,
              count: rateLimit.count,
              limit: rateLimit.limit,
              windowSeconds: rateLimit.windowSeconds,
              source: rateLimit.source,
            },
            'Automação pulada: rate-limit por tenant+regra excedido nesta janela.',
          );
          await this.recordSkipHistory(automation, action, event, correlationId, {
            status: 'skipped_rate_limited',
            reason: `rate-limit excedido: ${rateLimit.count}/${rateLimit.limit} em ${rateLimit.windowSeconds}s (${rateLimit.source})`,
          await this.recordHistorySafely({
            automationId: automation.id,
            automationName: automation.name,
            organizationId: event.organizationId,
            correlationId,
            trigger: event.trigger,
            entity: event.entity,
            entityId: event.entityId,
            action,
            actionConfig: automation.actionConfig,
            eventData: event.data,
            status: 'blocked_cycle',
            reason: 'cycle_detected',
            startedAt: new Date(),
            finishedAt: new Date(),
            retryCount: 0,
          });
          continue;
        }

        // Dedupe de disparo: mesmo evento de gatilho (replay, corrida entre workers) para a
        // mesma automação, dentro da janela de TTL, não executa a ação uma segunda vez. Ver
        // `automation-idempotency.service.ts` para a justificativa completa da chave e do
        // fail-open quando o Redis está indisponível.
        const idempotencyKey = buildTriggerIdempotencyKey({
          automationId: automation.id,
          organizationId: event.organizationId,
          entity: event.entity,
          entityId: event.entityId,
          trigger: event.trigger,
          data: event.data,
        });
        const claim = await claimAutomationTrigger(idempotencyKey);
        if (claim === 'duplicate') {
          logger.info(
            {
              automationId: automation.id,
              name: automation.name,
              correlationId,
              entityId: event.entityId,
            },
            'Disparo de automação ignorado: mesmo evento já processado dentro da janela de dedupe.',
          );
          await this.recordSkipHistory(automation, action, event, correlationId, {
            status: 'skipped_duplicate',
            reason:
              'mesmo evento já processado dentro da janela de dedupe' +
              (quotaRefund === 'refunded'
                ? '; sem efeito: cota estornada'
                : quotaRefund === 'deferred'
                  ? '; sem efeito: cota não estornada ainda (cleanup diferido agendado; segue consumida até estornar)'
                  : '; sem efeito: cota não estornada (segue consumida na janela)'),
            idempotencyKey,
            claim,
          await this.recordHistorySafely({
            automationId: automation.id,
            automationName: automation.name,
            organizationId: event.organizationId,
            correlationId,
            trigger: event.trigger,
            entity: event.entity,
            entityId: event.entityId,
            action,
            actionConfig: automation.actionConfig,
            eventData: event.data,
            reason: 'duplicate_trigger_claim',
            startedAt: new Date(),
            finishedAt: new Date(),
            retryCount: 0,
          });
          continue;
        }

        const startedAt = new Date();
        const result = await automationChain.run([...chain, automation.id], () =>
          this.runActionWithRetry({ ...automation, action }, event),
        );
        if (result.success) {
          await recordAutomationCircuitSuccess({
            organizationId: event.organizationId,
            automationId: automation.id,
          });
        } else if (result.disabled) {
          // Parada pelo kill-switch entre tentativas não é falha final do provider:
          // não alimenta o circuit-breaker; probe half-open é liberado como nos skips.
          if (circuit.probe) {
            await releaseAutomationCircuitProbe(
              { organizationId: event.organizationId, automationId: automation.id },
              circuit.probeUntil,
            );
          }
        } else {
          const recorded = await recordAutomationCircuitFailure({
            organizationId: event.organizationId,
            automationId: automation.id,
          });
          if (recorded.open) {
            logger.error(
              {
                automationId: automation.id,
                name: automation.name,
                organizationId: event.organizationId,
                failures: recorded.failures,
                source: recorded.source,
              },
              'Circuit-breaker da automação aberto; regra pausada temporariamente.',
            );
          }
        }

        // Contador/última execução avançam em sucesso E falha (observabilidade G4) e nunca
        // derrubam o lote: antes, um erro neste update abortava as automações restantes e
        // o histórico de sucesso nem era gravado, com a ação já executada.
        await this.markRunSafely(automation.id, event.organizationId, revalidatedUpdatedAt);

        if (result.success) {
          await prisma.automation.update({
            where: { id: automation.id },
            data: { lastRunAt: new Date(), runCount: { increment: 1 } },
          });
          executed++;
          await this.recordTelemetrySafely(
            automation.id,
            event.organizationId,
            true,
            automation.updatedAt,
          );

          await this.recordHistorySafely({
            automationId: automation.id,
            automationName: automation.name,
            organizationId: event.organizationId,
            correlationId,
            trigger: event.trigger,
            entity: event.entity,
            entityId: event.entityId,
            action,
            actionConfig: automation.actionConfig,
            eventData: event.data,
            status: 'success',
            startedAt,
            finishedAt: new Date(),
            retryCount: result.attempts - 1,
          });
        } else {
          await this.recordHistorySafely({
            automationId: automation.id,
            automationName: automation.name,
            organizationId: event.organizationId,
            correlationId,
            trigger: event.trigger,
            entity: event.entity,
            entityId: event.entityId,
            action,
            actionConfig: automation.actionConfig,
            eventData: event.data,
            status: 'failed',
            startedAt,
            finishedAt: new Date(),
            error: result.error,
            retryCount: result.attempts - 1,
          });
          // Verdade de estado + DLQ: falha final não some no log. O registro
          // dead-letter (AuditLog QUEUE_DEAD_LETTER, sanitizado, com reprocessKey)
          // é a trilha durável para reprocessamento manual governado; a fila de
          // execução durável completa (outbox/BullMQ) segue como frente do dono
          // de filas, sem fingir que este registro já reexecuta sozinho.
          await recordDeadLetter({
            queue: 'automation-action',
            jobId: correlationId,
            jobName: action,
            organizationId: event.organizationId,
            attemptsMade: result.attempts,
            error: result.error,
            correlationId,
            data: {
              automationId: automation.id,
              automationName: automation.name,
              trigger: event.trigger,
              entity: event.entity,
              entityId: event.entityId,
              idempotencyKey,
            },
          });
          // Claim feito antes de executar não pode bloquear o replay legítimo
          // após falha final (perda silenciosa pelo TTL).
          if (claim === 'claimed') await releaseAutomationTrigger(idempotencyKey);
          await this.recordTelemetrySafely(
            automation.id,
            event.organizationId,
            false,
            automation.updatedAt,
          );
          logger.error(
            {
              err: result.error,
              automationId: automation.id,
              name: automation.name,
              correlationId,
              attempts: result.attempts,
            },
            'Automação falhou ao executar após esgotar as tentativas',
          );
        }
      }
    } catch (err: any) {
      logger.error({ err, trigger: event.trigger }, 'Falha ao avaliar automações');
    }
    return executed;
  }

  /**
   * Telemetria tenant-scoped e fail-safe: `lastRunAt` avança também em falha final
   * (regra que só falha não pode parecer "nunca rodou"), `runCount` só em sucesso.
   * Falha aqui não desfaz a ação nem impede o histórico das demais regras.
   */
  private async recordTelemetrySafely(
    automationId: string,
    organizationId: string,
    success: boolean,
  private async markRunSafely(
    loadedUpdatedAt: Date,
  ): Promise<void> {
    try {
      // `updatedAt` (@updatedAt) é a versão otimista do PUT: telemetria não é edição e
      // não pode avançá-lo, senão regra ativa gera 409 espúrio para quem está editando.
      // Grava o mesmo instante explicitamente, guardado por tenant/id/valor lido; se uma
      // edição real venceu a corrida (count 0), relê o novo instante e preserva esse —
      // sem sobrescrever a edição nem vazar para outro tenant.
      // Grava o mesmo instante explicitamente, guardado pelo valor lido; se uma edição
      // real venceu a corrida (count 0), relê o novo instante e preserva esse.
      let expectedUpdatedAt = loadedUpdatedAt;
      for (let attempt = 0; attempt < 2; attempt++) {
        const { count } = await prisma.automation.updateMany({
          where: { id: automationId, organizationId, updatedAt: expectedUpdatedAt },
          data: success
            ? { lastRunAt: new Date(), runCount: { increment: 1 }, updatedAt: expectedUpdatedAt }
            : { lastRunAt: new Date(), updatedAt: expectedUpdatedAt },
          data: {
            lastRunAt: new Date(),
            runCount: { increment: 1 },
            updatedAt: expectedUpdatedAt,
          },
        });
        if (count > 0) return;
        const current = await prisma.automation.findFirst({
          where: { id: automationId, organizationId },
          select: { updatedAt: true },
        });
        if (!current) return;
        expectedUpdatedAt = current.updatedAt;
      }
    } catch (err: any) {
      logger.error(
        { err, automationId, organizationId },
        'Falha ao atualizar lastRunAt/runCount da automação (execução já concluída)',
        'Falha ao atualizar telemetria da automação',
      );
    }
  }

  /**
   * Não-execução por proteção do motor (circuit/rate-limit/ciclo/duplicado) também é
   * fato operacional auditável (G4): sem isto, regra pulada só existia no log e a
   * leitura de histórico não distinguia "não disparou" de "foi barrada". Não avança
   * runCount/lastRunAt — telemetria de execução continua só de quem executou.
   * Condição que não casa NÃO entra aqui: é filtro normal de alto volume, não skip.
   */
  private async recordSkipHistory(
    automation: { id: string; name: string; actionConfig: unknown },
    action: string,
    event: AutomationEvent,
    correlationId: string,
    skip: {
      status:
        | 'skipped_circuit_open'
        | 'skipped_rate_limited'
        | 'skipped_cycle'
        | 'skipped_duplicate'
        | 'skipped_disabled';
      reason: string;
      idempotencyKey?: string;
      claim?: 'claimed' | 'duplicate' | 'unavailable';
    },
  ): Promise<void> {
    const now = new Date();
    await this.recordHistorySafely({
      automationId: automation.id,
      automationName: automation.name,
      organizationId: event.organizationId,
      correlationId,
      trigger: event.trigger,
      entity: event.entity,
      entityId: event.entityId,
      action,
      actionConfig: automation.actionConfig,
      eventData: event.data,
      status: skip.status,
      reason: skip.reason,
      idempotencyKey: skip.idempotencyKey,
      claim: skip.claim,
      startedAt: now,
      finishedAt: now,
    });
  }

  /**
   * Skip de disparo sem regra carregada (divergência de tenant, trigger não
   * suportado, teto de regras): um registro por evento, `automationId` null — as
   * regras excedentes/desconhecidas não foram carregadas e não são inventadas.
   * `organizationId` é quem responde pela trilha (contexto na divergência).
   */
  private async recordEventSkipHistory(
    event: AutomationEvent,
    organizationId: string,
    skip: {
      status: 'skipped_tenant_mismatch' | 'skipped_unsupported_trigger' | 'skipped_cap_exceeded';
      reason: string;
    },
  ): Promise<void> {
    const now = new Date();
    await this.recordHistorySafely({
      automationId: null,
      automationName: null,
      organizationId,
      correlationId: randomUUID(),
      trigger: event.trigger,
      entity: event.entity,
      entityId: event.entityId,
      action: null,
      // Divergência: payload é de outro tenant, não entra na trilha do contexto.
      eventData: skip.status === 'skipped_tenant_mismatch' ? undefined : event.data,
      status: skip.status,
      reason: skip.reason,
      startedAt: now,
      finishedAt: now,
    });
  }

  private async recordHistorySafely(
    input: Parameters<typeof automationHistoryService.record>[0],
  ): Promise<void> {
    try {
      await automationHistoryService.record(input);
    } catch (err: any) {
      // A trilha de auditoria é obrigatória para observabilidade, mas continua sendo efeito
      // colateral: uma indisponibilidade do AuditLog não pode desfazer a ação comercial que
      // já aconteceu nem derrubar o salvamento do lead que originou o evento.
      logger.error(
        { err, automationId: input.automationId, correlationId: input.correlationId },
        'Falha ao persistir histórico da automação',
      );
    }
  }

  /**
   * Executa a ação com retry e backoff linear para falhas transitórias.
   *
   * `PermanentAutomationError` (config/validação da regra — ver a classe) nunca é reexecutado:
   * tentar de novo daria o mesmo resultado, só mais devagar. Qualquer outro erro (DB indisponível,
   * SMTP fora do ar, falha de rede na chamada de voz) é tratado como transitório e reexecutado até
   * `MAX_ACTION_ATTEMPTS`, com backoff linear (`ACTION_RETRY_BASE_DELAY_MS * tentativa`) entre elas.
   *
   * Nunca lança: o chamador (`handleScoped`) decide o que fazer com sucesso/falha via o resultado
   * discriminado, para poder registrar `retryCount` no histórico mesmo em caso de falha final.
   */
  private async runActionWithRetry(
    automation: { id: string; name: string; action: string; actionConfig: unknown },
    event: AutomationEvent,
  ): Promise<RunActionWithRetryResult> {
    let lastError: unknown;
    const attemptState: ActionAttemptState = {};

    for (let attempt = 1; attempt <= MAX_ACTION_ATTEMPTS; attempt++) {
      try {
        await this.runAction(automation, event, attemptState);
        return { success: true, attempts: attempt };
      } catch (err: any) {
        lastError = err;
        const permanent = err instanceof PermanentAutomationError;
        const isLastAttempt = attempt === MAX_ACTION_ATTEMPTS;

        if (permanent || isLastAttempt) {
          return { success: false, attempts: attempt, error: err };
        }

        logger.warn(
          {
            err,
            automationId: automation.id,
            name: automation.name,
            attempt,
            maxAttempts: MAX_ACTION_ATTEMPTS,
          },
          'Ação de automação falhou; tentando novamente após backoff.',
        );
        await sleep(ACTION_RETRY_BASE_DELAY_MS * attempt);
      }
    }

    // Inatingível (o loop sempre retorna dentro de `MAX_ACTION_ATTEMPTS` iterações), mas
    // satisfaz o checador de tipos sem precisar de `!`/`as` no retorno.
    return { success: false, attempts: MAX_ACTION_ATTEMPTS, error: lastError };
  }

  private async runAction(
    automation: { id: string; name: string; action: string; actionConfig: unknown },
    event: AutomationEvent,
    attemptState: ActionAttemptState = {},
  ): Promise<void> {
    const config = (automation.actionConfig ?? {}) as Record<string, unknown>;

    if (automation.action === 'Notificar equipe') {
      const c = config as NotifyConfig;
      const title = renderTemplate(c.title || automation.name, event.data);
      const body = c.body ? renderTemplate(c.body, event.data) : null;

      // Guardado por `attemptState`: num retry motivado só pela falha do envio de e-mail
      // abaixo, a notificação in-app já criada numa tentativa anterior não é recriada.
      if (!attemptState.inAppNotificationCreated) {
        await notificationService.create({
          organizationId: event.organizationId,
          title,
          body,
          kind: c.kind ?? 'Info',
          entity: event.entity,
          entityId: event.entityId,
          automationId: automation.id,
        });
        attemptState.inAppNotificationCreated = true;
      }

      if (c.channel === 'email') {
        const to = c.to ? renderTemplate(c.to, event.data) : '';
        if (!to) {
          // Config da regra, não falha transitória — repetir não cria um destinatário.
          throw new PermanentAutomationError(
            'A ação "Notificar equipe" com canal de e-mail precisa de um destinatário ("to").',
          );
        }
        const { sendEmail, MailerNotConfiguredError } = await import('../../lib/email/mailer.js');
        try {
          await sendEmail({ to, subject: title, text: body || title });
        } catch (error: any) {
          // Sem SMTP configurado, a notificação interna já foi criada acima (o time não
          // fica sem aviso nenhum) — só o e-mail extra não sai. Propaga um erro claro para
          // o histórico da automação registrar a causa, em vez de fingir sucesso total.
          // Ausência de config (env var) não muda entre tentativas — não retryable.
          if (error instanceof MailerNotConfiguredError) {
            throw new PermanentAutomationError(
              'Canal de e-mail não configurado (SMTP_HOST ausente) — a notificação interna foi criada normalmente.',
            );
          }
          // Qualquer outra falha do transporte SMTP (timeout, recusa de conexão, 4xx/5xx
          // do provedor) é tratada como transitória e entra no retry do chamador.
          throw error;
        }
      }
      return;
    }

    if (automation.action === 'Criar atividade') {
      // Em evento de Lead, o próprio evento É o lead. Em evento de Activity (ex.: "Atividade
      // concluída"), o lead vem em event.data.leadId.
      const leadId =
        event.entity === 'Lead'
          ? event.entityId
          : typeof event.data.leadId === 'string'
            ? event.data.leadId
            : null;
      if (!leadId) {
        // Dado do evento, não instabilidade de rede/DB — retentar não cria um lead do nada.
        throw new PermanentAutomationError(
          'A ação "Criar atividade" precisa de um lead vinculado ao evento.',
        );
      }
      await this.assertLeadBelongsToTenant(leadId, event.organizationId);
      // leadId pode vir de event.data (payload do evento), não só da entidade
      // disparadora: conferir contra o tenant antes de gravar Activity com
      // organizationId do evento e lead estrangeiro (FK simples, sem amarra).
      // Lead fora do tenant é erro de dado permanente — retry não resolve.
      try {
        await assertLeadInTenant(event.organizationId, leadId);
      } catch {
        throw new PermanentAutomationError(
          'A ação "Criar atividade" referencia lead fora da organização do evento.',
        );
      }
      const c = config as CreateActivityConfig;
      const date = new Date();
      date.setDate(date.getDate() + (Number(c.dueInDays) || 1));

      await prisma.activity.create({
        data: {
          organizationId: event.organizationId,
          leadId,
          type: (c.type || 'Follow_up') as never,
          owner: c.owner || String(event.data.owner ?? 'Não atribuído'),
          date,
          status: 'Pendente' as never,
          observations: renderTemplate(
            c.observations || `Criada pela automação "${automation.name}".`,
            event.data,
          ),
        },
      });
      return;
    }

    if (automation.action === 'Ligar via SDR de Voz') {
      if (event.entity !== 'Lead') {
        // Config/tipo do evento, não instabilidade externa — nunca vira "Lead" tentando de novo.
        throw new PermanentAutomationError(
          'A ação "Ligar via SDR de Voz" só se aplica a eventos de lead.',
        );
      }
      const { callLead, SuppressedNumberError } = await import(
        '../integrations/birth-voice/birthVoice.service.js'
      );
      const { isWithinCallWindow } = await import('../integrations/birth-voice/coldCall.policy.js');
      const { callWindowFromEnv } = await import('../integrations/birth-voice/coldCall.service.js');

      if (!isWithinCallWindow(new Date(), callWindowFromEnv())) {
        logger.info(
          { automationId: automation.id, leadId: event.entityId },
          'Automação de SDR de voz não ligou: fora da janela comercial de ligações.',
        );
        return;
      }

      try {
        // Nota de limitação conhecida: se `callLead` falhar de forma transitória DEPOIS de a
        // chamada já ter sido efetivamente iniciada no provedor (resposta perdida na volta),
        // o retry abaixo pode discar de novo — `birthVoice.service.ts` não expõe hoje uma
        // chave de idempotência por tentativa para evitar isso (fora do escopo deste agente,
        // que só edita `src/features/automations/**`). Risco aceito nesta mudança: o cenário
        // real e frequente que motivou a tarefa (evento duplicado por replay/corrida) já é
        // coberto pelo dedupe de disparo em `automation-idempotency.service.ts`, que impede a
        // automação de sequer chegar a chamar `callLead` duas vezes para o MESMO evento.
        await callLead(event.organizationId, event.entityId);
      } catch (error: any) {
        // Número com opt-out é a regra funcionando, não uma falha.
        if (!(error instanceof SuppressedNumberError)) throw error;
        logger.info(
          { automationId: automation.id, leadId: event.entityId },
          'Automação de SDR de voz não ligou: número na lista de bloqueio (opt-out).',
        );
      }
      return;
    }

    if (automation.action === 'Chamar webhook externo') {
      const c = config as unknown as WebhookActionConfig;
      if (!c.url) {
        throw new PermanentAutomationError('Ação "Chamar webhook externo" requer o campo "url".');
      }
      const targetUrl = renderTemplate(c.url, event.data);
      const method = c.method ?? 'POST';
      const timeoutMs = c.timeoutMs ?? 10_000;
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        ...(c.headers ?? {}),
      };
      if (c.secret) {
        headers['x-automation-secret'] = c.secret;
      }

      let bodyData: string | undefined;
      if (method !== 'GET') {
        const rawBody = c.body ?? {
          event: event.trigger,
          entity: event.entity,
          entityId: event.entityId,
          data: event.data,
          organizationId: event.organizationId,
        };
        bodyData =
          typeof rawBody === 'string'
            ? renderTemplate(rawBody, event.data)
            : JSON.stringify(rawBody);
      }

      const response = await fetch(targetUrl, {
        method,
        headers,
        body: bodyData,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        throw new Error(
          `Webhook externo retornou status HTTP ${response.status}: ${response.statusText}`,
        );
      }
      return;
    }

    if (automation.action === 'Atualizar campo customizado') {
      const c = config as unknown as UpdateCustomFieldActionConfig;
      if (!c.field) {
        throw new PermanentAutomationError(
          'Ação "Atualizar campo customizado" requer o campo "field".',
        );
      }
      const targetEntity = c.entity ?? event.entity;
      const targetEntityId = c.entityId ?? event.entityId;

      if (targetEntity === 'Lead') {
        const val = typeof c.value === 'string' ? renderTemplate(c.value, event.data) : c.value;
        await prisma.lead.update({
          where: { id: targetEntityId, organizationId: event.organizationId },
          data: { [c.field]: val } as any,
        });
        return;
      }
      return;
    }

    if (automation.action === 'Enrich lead') {
      const leadId =
        event.entity === 'Lead' ? event.entityId : (event.data.leadId as string | undefined);
      if (!leadId) {
        throw new PermanentAutomationError(
          'Ação "Enrich lead" precisa de um lead vinculado ao evento.',
        );
      }
      await this.assertLeadBelongsToTenant(leadId, event.organizationId);
      // leadId pode vir de event.data: não publicar pedido de enriquecimento
      // para lead de outra organização (consumidor gastaria provider no alvo errado).
      try {
        await assertLeadInTenant(event.organizationId, leadId);
      } catch {
        throw new PermanentAutomationError(
          'Ação "Enrich lead" referencia lead fora da organização do evento.',
        );
      }
      const { domainEventMesh } = await import('../../lib/queue/domainEventMesh.service.js');
      await domainEventMesh.publish(
        {
          eventType: 'LEAD_ENRICHMENT_REQUESTED' as any,
          eventVersion: '1.0.0',
          organizationId: event.organizationId,
          correlationId: `enrich-${leadId}`,
          producer: 'automation-engine',
          aggregateId: leadId,
          payload: {
            leadId,
            trigger: event.trigger,
          },
        },
        {
          // Mesma identidade do dedupe de disparo (automation-idempotency.service.ts):
          // retry da ação ou re-execução do mesmo evento não duplica o pedido de enrich;
          // um evento de gatilho genuinamente distinto gera hash distinto e publica normal.
          idempotencyKey: `lead-enrichment:${buildTriggerIdempotencyKey({
            automationId: automation.id,
            organizationId: event.organizationId,
            entity: event.entity,
            entityId: event.entityId,
            trigger: event.trigger,
            data: event.data,
          })}`,
        },
      );
      return;
    }

    if (automation.action === 'Mover para outra etapa de cadência') {
      const c = config as unknown as CadenceActionConfig;
      if (!c.cadenceId) {
        throw new PermanentAutomationError(
          'Ação "Mover para outra etapa de cadência" requer "cadenceId".',
        );
      }
      const leadId =
        c.leadId ??
        (event.entity === 'Lead' ? event.entityId : (event.data.leadId as string | undefined));
      if (!leadId) {
        throw new PermanentAutomationError(
          'Ação "Mover para outra etapa de cadência" precisa de um leadId.',
        );
      }
      await this.assertLeadBelongsToTenant(leadId, event.organizationId);
      // leadId pode vir da config da regra ou de event.data: enrollment de
      // cadência usa FK simples — lead estrangeiro não entra na cadência do tenant.
      try {
        await assertLeadInTenant(event.organizationId, leadId);
      } catch {
        throw new PermanentAutomationError(
          'Ação "Mover para outra etapa de cadência" referencia lead fora da organização do evento.',
        );
      }
      await cadenceIntegrationService.executeCadenceAction(event.organizationId, leadId, c);
      return;
    }

    // Ação inexistente no catálogo — problema de config da regra, não retentável.
    throw new PermanentAutomationError(`Ação desconhecida: ${automation.action}`);
  }
}

export const automationEngine = new AutomationEngine();
