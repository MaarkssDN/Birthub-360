// Onda 3 do pacote birthhub360_copiloto_ai_pack ("Transcrição + Resumo"): worker assíncrono
// disparado por `POST .../audio/complete` (CopilotoIaController) depois que a extensão termina de
// subir o áudio da reunião pro storage S3-compatível. Baixa o objeto, transcreve via Whisper,
// grava os segmentos (reaproveita `CopilotoIaUseCases.addTranscriptSegments` — mesma validação de
// status/consentimento do resto do módulo, não duplicada aqui) e gera um resumo executivo
// reaproveitando `MeetingSynthesisService` (já existe em `src/features/chatbook/`).
//
// Onda 5 ("Intelligence"): também extrai objeções/concorrentes/buying signals
// (`conversationIntelligence.service.ts`, dono deste módulo — não cruza feature) e, se a conversa
// tem um Lead vinculado, calcula e grava um `CopilotoDealHealthSnapshot` com fórmula determinística
// (`dealHealthScoring.ts` — só a EXTRAÇÃO dos sinais usa IA, combinar em score é aritmética
// documentada e reproduzível).
//
// Onda 6 ("Forecast/Coaching/CS-Churn"): no mesmo snapshot, também grava um ajuste de
// probabilidade complementar ao CRM (`forecastAdjustment.ts`, nunca substitui `Lead.probability`)
// e um risco de churn (`computeChurnRiskScore`, sobre reclamações/bloqueios extraídos na mesma
// chamada de `extractConversationIntelligence`). Roda ainda uma SEGUNDA chamada de IA dedicada
// pra avaliação de coaching (`coachingEvaluation.service.ts`) — tarefa de natureza diferente
// (avaliar TÉCNICA, não extrair conteúdo), por isso não reaproveita o prompt de extração.
//
// A dependência de síntese é injetada via `MeetingSynthesisPort` (`src/shared/contracts/
// meetingSynthesis.contract.ts`), nunca importada diretamente — `no-cross-feature-imports`
// (.dependency-cruiser.cjs) proíbe `copiloto-ia` importar internals de `chatbook`. Quem monta a
// instância real (`new MeetingSynthesisService()`) é a composição root de cada processo
// (`worker.ts`/`src/bootstrap/workers.ts`), passada para `createCopilotoTranscriptionWorker(...)`.
import { type ConnectionOptions, type Job, Queue, Worker } from 'bullmq';
import { assertAiBudgetNotExceeded } from '../../../lib/ai/budget.js';
import { requestContext } from '../../../lib/async-context.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { isFinalAttempt, recordDeadLetter } from '../../../lib/queue/deadLetter.js';
import { registerQueueForMetrics } from '../../../lib/queue/metrics.js';
import { connection, queuesEnabled } from '../../../lib/queue/redis.js';
import { getDownloadUrl } from '../../../lib/storage/index.js';
import type { MeetingSynthesisPort } from '../../../shared/contracts/meetingSynthesis.contract.js';
import { assertPiiExternalConsent } from '../../../shared/services/aiPiiConsent.service.js';
import {
  CopilotoIaUseCases,
  runWithCopilotoSystemActor,
} from '../application/CopilotoIaUseCases.js';
import {
  computeChurnRiskScore,
  computeDealHealthScore,
  type SentimentScore,
} from '../application/dealHealthScoring.js';
import { computeAiProbabilityAdjustment } from '../application/forecastAdjustment.js';
import { evaluateConversationCoaching } from '../infra/coachingEvaluation.service.js';
import { extractConversationIntelligence } from '../infra/conversationIntelligence.service.js';
import { synthesizeMeetingWithDeadline } from '../infra/meetingSynthesisCall.js';
import { PrismaCopilotoIaRepository } from '../infra/PrismaCopilotoIaRepository.js';
import {
  isWhisperConfigured,
  transcribeAudioWithWhisper,
  WHISPER_MAX_AUDIO_BYTES,
  WHISPER_USD_PER_MINUTE,
} from '../infra/whisperTranscription.service.js';

export const COPILOTO_TRANSCRIPTION_QUEUE_NAME = 'copiloto-ia-transcription-queue';

export interface TranscribeConversationJobData {
  conversationId: string;
  organizationId: string;
}

const repository = new PrismaCopilotoIaRepository();
const useCases = new CopilotoIaUseCases(repository);

/** Custo do Whisper é por MINUTO de áudio, não por token — não passa por `logAiUsage()` (feito
 * pra chat completions). Grava direto em `AILog` pra entrar na MESMA soma que
 * `assertAiBudgetNotExceeded()`/o dashboard de Consumo de IA já leem (`AILog.cost`). */
async function recordWhisperCost(organizationId: string, durationSeconds: number): Promise<void> {
  const cost = (durationSeconds / 60) * WHISPER_USD_PER_MINUTE;
  try {
    await prisma.aILog.create({
      data: {
        model: 'whisper-1',
        tokens: 0,
        cost,
        latencyMs: 0,
        promptId: 'copiloto-ia-transcription',
        organizationId,
      },
    });
  } catch (err: any) {
    logger.warn(
      { err, organizationId },
      '[copiloto-ia] falha ao registrar custo do Whisper em AILog',
    );
  }
}

/**
 * Lê o corpo do download com teto de bytes: `content-length` pode estar ausente ou mentir, e
 * `arrayBuffer()` carregaria o objeto inteiro em memória antes de qualquer checagem de tamanho
 * (um objeto gigante no storage derrubaria o worker por OOM, sem retry/DLQ úteis). Retorna
 * `null` ao exceder o teto, cancelando a leitura sem consumir o restante.
 */
async function readAudioBufferCapped(res: Response, maxBytes: number): Promise<Buffer | null> {
  const reader = res.body?.getReader?.();
  if (!reader) {
    const buffer = Buffer.from(await res.arrayBuffer());
    return buffer.length > maxBytes ? null : buffer;
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, total);
}

/** Chave estável de um insight já persistido, para o retry não duplicar o mesmo efeito quando
 * a extração devolve o mesmo item (comparação por conteúdo, independente da ordem das chaves). */
function insightKey(type: string, valueJson: unknown): string {
  const stable = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, entry]) => [key, stable(entry)]),
      );
    }
    return value;
  };
  return `${type}:${JSON.stringify(stable(valueJson))}`;
}

const SENTIMENT_SCORES: SentimentScore[] = [
  'Muito Positivo',
  'Positivo',
  'Neutro / Cauteloso',
  'Negativo',
];

/** Sentimento do resumo já persistido numa tentativa anterior — reusado no snapshot sem
 * rechamar a síntese. Valor fora do domínio conhecido é tratado como ausente, nunca assumido. */
function sentimentFromPersistedSummary(valueJson: unknown): SentimentScore | null {
  if (!valueJson || typeof valueJson !== 'object') return null;
  const sentiment = (valueJson as Record<string, unknown>).sentimentScore;
  return SENTIMENT_SCORES.includes(sentiment as SentimentScore)
    ? (sentiment as SentimentScore)
    : null;
}

export async function runTranscribeConversationJob(
  data: TranscribeConversationJobData,
  deps: { meetingSynthesisPort: MeetingSynthesisPort },
  attempt?: { attemptsMade: number; attempts?: number },
): Promise<void> {
  // Job enfileirado após ownership HTTP: capacidade de sistema explícita, nunca
  // inferida da ausência de ator. Tenant continua vindo do payload do job.
  return requestContext.run({ tenantId: data.organizationId }, () =>
    runWithCopilotoSystemActor(() => runTranscribeConversationJobAsSystem(data, deps)),
  );
}

async function runTranscribeConversationJobAsSystem(
  data: TranscribeConversationJobData,
  deps: { meetingSynthesisPort: MeetingSynthesisPort },
): Promise<void> {
  const { conversationId, organizationId } = data;
  // Dentro do processor, `attemptsMade` ainda não conta a tentativa corrente (0 na 1ª de 3);
  // sem `attempt` (chamada direta/teste), trata como tentativa final.
  const finalAttempt = !attempt || isFinalAttempt(attempt.attemptsMade + 1, attempt.attempts);

  await requestContext.run({ tenantId: organizationId }, async () => {
    const state = await repository.getConversationState(organizationId, conversationId);
    if (!state) {
      logger.warn(
        { conversationId, organizationId },
        '[copiloto-ia] conversa não encontrada para transcrição — job descartado',
      );
      return;
    }
    // Estado final (READY/FAILED/CANCELLED) não tem transição de saída: reprocessar só
    // pagaria Whisper de novo para falhar em `addTranscriptSegments`/`markReady` (409).
    // Job duplicado/manual sobre conversa encerrada é descartado sem chamada externa.
    if (state.status === 'READY' || state.status === 'FAILED' || state.status === 'CANCELLED') {
      logger.warn(
        { conversationId, organizationId, status: state.status },
        '[copiloto-ia] conversa em estado final — transcrição não reprocessada',
      );
      return;
    }
    // Gate do PARTICIPANTE (FIX-STT-GOV-20261215): `startCapture` exige consentimento para
    // iniciar a captura, mas recusa/revogação posterior ou upload fora desse fluxo chegavam
    // até aqui sem revalidação — e este worker envia o áudio a um provedor externo (Whisper).
    // Fail-closed antes de qualquer chamada externa, mesmo padrão do gate da organização
    // abaixo: só `GRANTED`/`NOT_REQUIRED` transcrevem.
    if (state.consentStatus !== 'GRANTED' && state.consentStatus !== 'NOT_REQUIRED') {
      logger.warn(
        { conversationId, organizationId, consentStatus: state.consentStatus },
        '[copiloto-ia] transcrição bloqueada: consentimento de gravação do participante não concedido.',
      );
      await repository.updateTranscriptionStatus(organizationId, conversationId, {
        transcriptionError:
          'Consentimento de gravação do participante não concedido — transcrição bloqueada.',
      });
      await useCases.markFailed(organizationId, conversationId).catch(() => {});
      return;
    }
    // Achado real de finalização (2026-09-04): `state.consentStatus` (checado por
    // `CopilotoIaUseCases.startCapture`, ver comentário do arquivo) é o consentimento do
    // PARTICIPANTE da reunião para SER GRAVADO — um eixo LGPD completamente diferente de
    // `assertPiiExternalConsent`, que é a base legal da ORGANIZAÇÃO (tenant) para enviar PII a um
    // provedor de IA externo (mesmo gate que já protege WhatsApp/SDR/Ops/Learning/Supervisor —
    // ver guardrails.service.ts). Este worker envia o áudio real (Whisper) e o texto da conversa
    // (extractConversationIntelligence/evaluateConversationCoaching) a provedores externos sem
    // nenhuma checagem deste segundo eixo — corrigido aqui, fail-closed, mesmo padrão já usado em
    // conversation-intelligence.service.ts (WhatsApp).
    try {
      assertPiiExternalConsent(organizationId);
    } catch (error: any) {
      logger.warn(
        { err: error, conversationId, organizationId },
        '[copiloto-ia] transcrição bloqueada: sem base legal LGPD registrada para enviar dado pessoal a provedor de IA externo.',
      );
      await repository.updateTranscriptionStatus(organizationId, conversationId, {
        transcriptionError:
          'Organização sem base legal LGPD registrada para enviar dado pessoal a provedor de IA externo.',
      });
      await useCases.markFailed(organizationId, conversationId).catch(() => {});
      return;
    }
    await repository.updateTranscriptionStatus(organizationId, conversationId, {
      transcriptionStartedAt: new Date(),
    });

    try {
      // AI-011: mesmo circuit breaker de orçamento mensal usado pelo gateway de chat — Whisper
      // não passa por `getAiModel()` (não é chat completion), então precisa da checagem explícita.
      await assertAiBudgetNotExceeded();

      // Checkpoint do retry: segmentos já persistidos são a transcrição válida da tentativa
      // anterior. Reusá-los como fonte do texto evita baixar o áudio e repagar o Whisper só
      // para refazer síntese/inteligência/coaching após uma falha posterior à gravação.
      const existingDetail = await repository.getConversationById(organizationId, conversationId);
      const existingSegments = existingDetail?.transcriptSegments ?? [];
      const existingInsights = existingDetail?.insights ?? [];
      const persistedInsightKeys = new Set(
        existingInsights.map((insight) => insightKey(insight.type, insight.valueJson)),
      const { signedUrl } = await getDownloadUrl(state.audioObjectKey);
      const audioRes = await fetch(signedUrl, { signal: AbortSignal.timeout(60_000) });
      if (!audioRes.ok) {
        throw new Error(`Download do áudio da conversa falhou (HTTP ${audioRes.status}).`);
      }
      const audioBuffer = Buffer.from(await audioRes.arrayBuffer());

      const whisperResult = await transcribeAudioWithWhisper(
        audioBuffer,
        state.audioMimeType || 'audio/webm',
      );
      const createInsightOnce = async (type: string, valueJson: unknown): Promise<void> => {
        const key = insightKey(type, valueJson);
        if (persistedInsightKeys.has(key)) return;
        await useCases.createInsight(organizationId, conversationId, { type, valueJson });
        persistedInsightKeys.add(key);
      };

      let transcriptText: string;
      // Segmentos só são checkpoint válido com transcriptionCompletedAt:
      // troca de áudio zera o checkpoint (updateConversationAudio) e os
      // segmentos antigos não podem ser reusados como transcrição do
      // áudio novo.
      if (existingSegments.length > 0 && existingDetail?.transcriptionCompletedAt) {
        transcriptText = existingSegments
          .map((segment) => segment.text.trim())
          .filter((text) => text.length > 0)
          .join(' ');
      } else if (existingDetail?.transcriptionCompletedAt) {
        // Checkpoint da transcrição vazia: o Whisper já rodou numa tentativa anterior e
        // devolveu texto vazio (nenhum segmento para persistir). `transcriptionCompletedAt`
        // gravado logo após a chamada distingue "transcrito vazio" de "não transcrito" sem
        // campo novo — sem isso, falha posterior (snapshot/markReady) repagava a transcrição.
        transcriptText = '';
      } else {
        if (!state.audioObjectKey) {
          logger.warn(
            { conversationId, organizationId },
            '[copiloto-ia] conversa sem áudio associado — nada para transcrever',
          );
          return;
        }
        if (!isWhisperConfigured()) {
          // Falha explícita (não silenciosa): sem OPENAI_API_KEY, todo job cai aqui até alguém
          // configurar — melhor um FAILED visível no backend do que um READY fabricado sem transcrição.
          await repository.updateTranscriptionStatus(organizationId, conversationId, {
            transcriptionError: 'OPENAI_API_KEY não configurada — transcrição indisponível.',
          });
          if (finalAttempt)
            await useCases.markFailed(organizationId, conversationId).catch(() => {});
          throw new Error('OPENAI_API_KEY não configurada.');
        }
        const { signedUrl } = await getDownloadUrl(state.audioObjectKey);
        // Mesmo motivo do timeout do Whisper: download pendurado segura o slot do worker e
        // impede retry/DLQ. 2 min é folgado para baixar o áudio do storage.
        const audioRes = await fetch(signedUrl, { signal: AbortSignal.timeout(2 * 60_000) });
        if (!audioRes.ok) {
          throw new Error(`Download do áudio da conversa falhou (HTTP ${audioRes.status}).`);
        }
        // Áudio vazio ou acima do limite do provedor (25 MB) é falha PERMANENTE: retry só
        // baixaria/subiria o mesmo arquivo gigante 3x (memória + banda) para o mesmo 413.
        // Falha explícita e final, sem chamada externa — chunking de áudio longo é frente própria.
        const declaredBytes = Number(audioRes.headers?.get('content-length') ?? Number.NaN);
        if (Number.isFinite(declaredBytes) && declaredBytes > WHISPER_MAX_AUDIO_BYTES) {
          await repository.updateTranscriptionStatus(organizationId, conversationId, {
            transcriptionError: `Áudio de ${declaredBytes} bytes excede o limite de ${WHISPER_MAX_AUDIO_BYTES} bytes do provedor de transcrição.`,
          });
          await useCases.markFailed(organizationId, conversationId).catch(() => {});
          return;
        }
        // Sem `content-length` confiável, o teto é imposto durante a leitura (stream), não
        // depois de carregar o objeto inteiro em memória.
        const audioBuffer = await readAudioBufferCapped(audioRes, WHISPER_MAX_AUDIO_BYTES);
        if (audioBuffer === null || audioBuffer.length === 0) {
          await repository.updateTranscriptionStatus(organizationId, conversationId, {
            transcriptionError:
              audioBuffer === null
                ? `Áudio excede o limite de ${WHISPER_MAX_AUDIO_BYTES} bytes do provedor de transcrição.`
                : 'Áudio vazio — nada para transcrever.',
          });
          await useCases.markFailed(organizationId, conversationId).catch(() => {});
          return;
        }

        const whisperResult = await transcribeAudioWithWhisper(
          audioBuffer,
          state.audioMimeType || 'audio/webm',
        );
        await recordWhisperCost(organizationId, whisperResult.durationSeconds);

        const segments = whisperResult.segments
          .filter((segment) => segment.text.trim().length > 0)
          .map((segment) => ({
            startMs: Math.max(0, Math.round(segment.start * 1000)),
            endMs: Math.max(0, Math.round(segment.end * 1000)),
            text: segment.text,
          }));
        if (segments.length > 0) {
          await useCases.addTranscriptSegments(organizationId, conversationId, segments);
        }
        transcriptText = whisperResult.text;
        // Checkpoint imediato da etapa de transcrição (não só no fim do pipeline): com
        // segmentos persistidos ou texto vazio, o retry reusa o resultado sem repagar o
        // Whisper. Texto não-vazio sem segmentos não ganha checkpoint — o texto só existe
        // nesta tentativa e o retry precisa rechamar para não perdê-lo.
        if (segments.length > 0 || !transcriptText.trim()) {
          await repository.updateTranscriptionStatus(organizationId, conversationId, {
            transcriptionCompletedAt: new Date(),
          });
        }
      }

      let sentimentScore: SentimentScore | null = null;
      let unresolvedObjectionsCount = 0;
      let buyingSignalsCount = 0;
      let competitorMentionsCount = 0;
      let complaintsCount = 0;
      let highSeverityComplaintsCount = 0;
      let blockersCount = 0;

      if (transcriptText.trim()) {
        // Resumo já persistido numa tentativa anterior não é regerado nem duplicado; o
        // sentimento dele alimenta o snapshot do retry.
        const persistedSummary = existingInsights.find((insight) => insight.type === 'resumo');
        if (persistedSummary) {
          sentimentScore = sentimentFromPersistedSummary(persistedSummary.valueJson);
        } else {
          const synthesis = await deps.meetingSynthesisPort.synthesizeMeeting({
            meetingTitle: state.title || 'Reunião comercial',
            participants: [],
            rawTranscript: transcriptText,
          });
          await createInsightOnce('resumo', synthesis);
          sentimentScore = synthesis.sentimentScore ?? null;
        }
      if (whisperResult.text.trim()) {
        const synthesis = await synthesizeMeetingWithDeadline(deps.meetingSynthesisPort, {
          meetingTitle: state.title || 'Reunião comercial',
          participants: [],
          rawTranscript: whisperResult.text,
        });
        await useCases.createInsight(organizationId, conversationId, {
          type: 'resumo',
          valueJson: synthesis,
        });
        sentimentScore = synthesis.sentimentScore ?? null;

        // Onda 5/6 — extração de objeções/concorrentes/buying signals/reclamações/promessas/
        // bloqueios, cada um como um `CopilotoInsight` PRÓPRIO (não só aninhado dentro do resumo)
        // para consumo futuro (ex.: sugestão automática de campo de CRM a partir de uma objeção).
        // Checkpoint da inteligência: marcador gravado só após persistir todos os
        // insights da extração. Retry com marcador não rechama o LLM de extração
        // (antes chamava e só depois deduplicava); contagens vêm do marcador.
        // Sem marcador (crash no meio do loop), extrai de novo e deduplica.
        const intelligenceCheckpoint = existingInsights.find(
          (insight) => insight.type === 'inteligencia_extraida',
        );
        if (intelligenceCheckpoint) {
          const counts = (intelligenceCheckpoint.valueJson ?? {}) as Record<string, unknown>;
          // Contagem corrompida (fracionária/negativa/não-finita) não alimenta
          // o snapshot: só inteiro não negativo vale, resto é 0.
          const num = (key: string) =>
            Number.isInteger(counts[key]) && (counts[key] as number) >= 0
              ? (counts[key] as number)
              : 0;
          unresolvedObjectionsCount = num('unresolvedObjectionsCount');
          buyingSignalsCount = num('buyingSignalsCount');
          competitorMentionsCount = num('competitorMentionsCount');
          complaintsCount = num('complaintsCount');
          highSeverityComplaintsCount = num('highSeverityComplaintsCount');
          blockersCount = num('blockersCount');
        } else {
        const intelligence = await extractConversationIntelligence(transcriptText);
        const intelligence = await extractConversationIntelligence(whisperResult.text, {
          timeoutMs: 180_000,
        });
        for (const objection of intelligence.objections) {
          await createInsightOnce('objecao', objection);
        }
        for (const competitor of intelligence.competitors) {
          await createInsightOnce('concorrente', competitor);
        }
        for (const signal of intelligence.buyingSignals) {
          await createInsightOnce('buying_signal', signal);
        }
        for (const complaint of intelligence.complaints) {
          await createInsightOnce('reclamacao', complaint);
        }
        for (const promise of intelligence.promises) {
          await createInsightOnce('promessa', promise);
        }
        for (const blocker of intelligence.blockers) {
          await createInsightOnce('bloqueio', blocker);
        }
        unresolvedObjectionsCount = intelligence.objections.filter((o) => !o.resolved).length;
        buyingSignalsCount = intelligence.buyingSignals.length;
        competitorMentionsCount = intelligence.competitors.length;
        complaintsCount = intelligence.complaints.length;
        highSeverityComplaintsCount = intelligence.complaints.filter(
          (c) => c.severity === 'alta',
        ).length;
        blockersCount = intelligence.blockers.length;
        await createInsightOnce('inteligencia_extraida', {
          unresolvedObjectionsCount,
          buyingSignalsCount,
          competitorMentionsCount,
          complaintsCount,
          highSeverityComplaintsCount,
          blockersCount,
        });
        }

        // Onda 6 — coaching é uma tarefa de avaliação, não de extração de conteúdo (prompt
        // dedicado) — uma avaliação por conversa (`conversationId` único no schema). No retry
        // após a gravação, recriar colidiria no unique e envenenaria a tentativa: se já existe,
        // nem a avaliação de IA é rechamada.
        const existingCoaching = await useCases.getCoachingEvaluation(
          organizationId,
          conversationId,
        );
        if (!existingCoaching) {
          const coaching = await evaluateConversationCoaching(transcriptText);
          await useCases.recordCoachingEvaluation(organizationId, conversationId, {
            rubricJson: coaching.rubric,
            overallScore: coaching.overallScore,
          });
        }
        // dedicado) — uma avaliação por conversa (`conversationId` único no schema).
        const coaching = await evaluateConversationCoaching(whisperResult.text, {
          timeoutMs: 180_000,
        });
        await useCases.recordCoachingEvaluation(organizationId, conversationId, {
          rubricJson: coaching.rubric,
          overallScore: coaching.overallScore,
        });
      }

      // Snapshot desta conversa já gravado numa tentativa anterior (marcado pelo
      // `conversationId` em factorsJson) não é duplicado no retry.
      const existingSnapshots = state.leadId
        ? await useCases.listDealHealthSnapshots(organizationId, state.leadId)
        : [];
      const snapshotAlreadyRecorded = existingSnapshots.some(
        (snapshot) =>
          snapshot.factorsJson &&
          typeof snapshot.factorsJson === 'object' &&
          (snapshot.factorsJson as Record<string, unknown>).conversationId === conversationId,
      );
      if (state.leadId && !snapshotAlreadyRecorded) {
        const { score, factors } = computeDealHealthScore({
          sentimentScore,
          unresolvedObjectionsCount,
          buyingSignalsCount,
          competitorMentionsCount,
        });
        const { score: churnRiskScore, factors: churnFactors } = computeChurnRiskScore({
          sentimentScore,
          complaintsCount,
          highSeverityComplaintsCount,
          blockersCount,
        });
        const crmProbability = await repository.getLeadProbability(organizationId, state.leadId);
        const { probabilityAi, reasons } = computeAiProbabilityAdjustment({
          crmProbability,
          dealHealthScore: score,
        });
        await useCases.recordDealHealthSnapshot(organizationId, {
          leadId: state.leadId,
          score,
          factorsJson: { ...factors, conversationId, sentimentScore },
          forecastProbabilityAi: probabilityAi,
          forecastReasons: reasons,
          churnRiskScore,
          churnFactorsJson: churnFactors,
        });
      }

      await repository.updateTranscriptionStatus(organizationId, conversationId, {
        transcriptionCompletedAt: new Date(),
        // Sucesso após retry não pode deixar o erro da tentativa anterior visível.
        transcriptionError: null,
      });
      await useCases.markReady(organizationId, conversationId);
    } catch (err: any) {
      const message = err instanceof Error ? err.message : String(err);
      await repository
        .updateTranscriptionStatus(organizationId, conversationId, { transcriptionError: message })
        .catch(() => {});
      // FAILED é estado terminal sem transição de saída: só marcar na tentativa final,
      // senão o retry do BullMQ nasce envenenado (409 em addTranscriptSegments/markReady)
      // e ainda repaga o Whisper a cada tentativa.
      if (finalAttempt) await useCases.markFailed(organizationId, conversationId).catch(() => {});
      throw err; // deixa o BullMQ decidir retry — dead-letter só na tentativa final (ver worker.on('failed')).
    }
  });
}

export function createCopilotoTranscriptionWorker(deps: {
  meetingSynthesisPort: MeetingSynthesisPort;
}) {
  const worker = new Worker(
    COPILOTO_TRANSCRIPTION_QUEUE_NAME,
    async (job: Job) =>
      runTranscribeConversationJob(job.data as TranscribeConversationJobData, deps, {
        attemptsMade: job.attemptsMade,
        attempts: job.opts.attempts,
      }),
    { connection: connection as ConnectionOptions, concurrency: 2 },
  );

  worker.on('failed', (job, err) => {
    logger.error(
      { err, jobId: job?.id, conversationId: job?.data?.conversationId },
      '[copiloto-ia] job de transcrição falhou',
    );
    if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
    void recordDeadLetter({
      queue: COPILOTO_TRANSCRIPTION_QUEUE_NAME,
      jobId: job.id,
      jobName: job.name,
      organizationId: job.data?.organizationId,
      attemptsMade: job.attemptsMade,
      error: err,
    });
  });

  worker.on('error', (err) => {
    logger.warn(
      { message: err.message },
      '[copiloto-ia] transcription worker error suprimido (Redis offline)',
    );
  });

  return worker;
}

// Mesmo padrão de `leadsQueue` (src/lib/queue/index.ts): `null` fora de `queuesEnabled` — não
// conecta no Redis avidamente em ambiente sem fila (ex.: suíte de testes de integração).
export const copilotoTranscriptionQueue = queuesEnabled
  ? new Queue(COPILOTO_TRANSCRIPTION_QUEUE_NAME, {
      connection: connection as ConnectionOptions,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 10_000 },
        removeOnComplete: { age: 24 * 60 * 60 },
        removeOnFail: { age: 7 * 24 * 60 * 60 },
      },
    })
  : null;
registerQueueForMetrics(COPILOTO_TRANSCRIPTION_QUEUE_NAME, copilotoTranscriptionQueue);

/**
 * Enfileira a transcrição — silencioso (loga e segue) quando a fila está desabilitada, mesmo
 * raciocínio de tolerância a falha do resto do módulo: a conversa já está `PROCESSING` com o
 * áudio salvo no storage, então nada se perde — um reprocessamento manual (fora do escopo desta
 * onda) sempre pode reenfileirar a partir do `audioObjectKey` já persistido.
 */
/** Superfície mínima da fila usada pelo enqueue — injetável para teste sem Redis. */
export interface TranscriptionQueueLike {
  getJob(
    jobId: string,
  ): Promise<{ getState(): Promise<string>; remove(): Promise<void> } | undefined | null>;
  add(name: string, data: TranscribeConversationJobData, opts: { jobId: string }): Promise<unknown>;
}

export async function enqueueTranscribeConversationJob(
  data: TranscribeConversationJobData,
  queue: TranscriptionQueueLike | null = copilotoTranscriptionQueue as TranscriptionQueueLike | null,
): Promise<void> {
  if (!queue) {
    logger.warn(
      { conversationId: data.conversationId },
      '[copiloto-ia] fila de transcrição desabilitada (ENABLE_QUEUES=false) — job não enfileirado',
    );
    return;
  }
  const jobId = `transcribe-${data.conversationId}`;
  // O jobId determinístico deduplica enquanto o job vive, mas o BullMQ RETÉM job concluído
  // (24h) e falho (7d): sem remover o terminal, um reenfileiramento legítimo (reprocesso
  // manual a partir do audioObjectKey) seria silenciosamente descartado como duplicado.
  // Job em espera/ativo/atrasado continua deduplicado — é o comportamento desejado.
  const existing = await queue.getJob(jobId).catch(() => null);
  if (existing) {
    const state = await existing.getState().catch(() => 'unknown');
    if (state === 'completed' || state === 'failed') {
      await existing.remove();
    } else {
      return;
    }
  }
  await queue.add('transcribe-conversation', data, { jobId });
}
