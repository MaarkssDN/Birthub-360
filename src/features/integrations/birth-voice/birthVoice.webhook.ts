import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import express, { type Request, type Response, Router } from 'express';
import { env } from '../../../config/env.js';
import { requestContext } from '../../../lib/async-context.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import type { CopilotoVoiceIngestionPort } from '../../../shared/contracts/copilotoVoiceIngestion.contract.js';
import { container } from '../../../shared/di/container.js';
import {
  claimWebhookDelivery,
  validateWebhookTimestamp,
  webhookDeliveryFingerprint,
} from '../../../shared/security/webhookReplayGuard.js';
import { checkOptOutStatus } from '../../../shared/services/optOutCheck.service.js';
import { resolveCadencePendingVoiceTouch } from '../../cadence/infra/cadenceWebhookResolver.js';
import { syncActivityToBitrix } from '../bitrix/service/outboundSync.js';
import { webhookPostOnly } from '../shared/webhookMethodGuard.js';
import { sendWhatsAppMessage } from '../whatsapp/whatsapp.service.js';
import {
  buildObservations,
  type CallEndedData,
  callMarker,
  callResultedInConversation,
  classifyCallOutcome,
  detectOptOut,
  detectRecordingConsent,
  isUnparsedEmptyBody,
  isValidSignature,
  pickCallablePhone,
} from './birthVoice.helpers.js';
import { recordOptOut } from './callSuppression.service.js';

type RecordOutcome = 'recorded' | 'duplicate' | 'lead-not-found';

async function recordCallResult(
  organizationId: string,
  leadId: string,
  data: CallEndedData,
): Promise<RecordOutcome> {
  // Roda com o tenant no contexto para a RLS enxergar a organização certa: este webhook não tem
  // JWT (quem chama é o Birth Voices Hub, não um usuário logado), então nada preencheria isso.
  return requestContext.run({ tenantId: organizationId }, async () => {
    // Como a RLS já limita à organização do contexto, achar o lead aqui é o que prova que o
    // organizationId que veio no payload é mesmo o dono deste lead.
    // FIX-LEADS-TENANT-8: tenant explícito no where (não só RLS do contexto) +
    // lead soft-deletado não recebe atividade/timeline/opt-out do webhook.
    const lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId, deletedAt: null },
      include: { contact: true, company: true },
    });
    if (!lead) return 'lead-not-found';

    // Antes da checagem de duplicidade e antes de qualquer escrita de atividade: o bloqueio é o
    // efeito mais importante deste webhook, e é o único que não pode se perder se uma escrita
    // posterior falhar. `recordOptOut` é idempotente, então a reentrega do evento não duplica.
    const detection = detectOptOut(data);
    if (detection.optOut) {
      // O número efetivamente discado é a fonte certa: o cadastro do lead pode ter vários, e
      // quem pediu para não ser incomodado foi quem atendeu neste. Só cai no cadastro quando
      // o Hub não informa `to`.
      const dialed = data.to ?? pickCallablePhone(lead.contact, lead.company);
      await recordOptOut({
        organizationId,
        phone: dialed,
        source: 'call-opt-out',
        reason: detection.evidence
          ? `Pedido na ligação (${detection.source}): "${detection.evidence}"`
          : `Pedido na ligação (${detection.source}).`,
        leadId,
        // Trecho real da transcrição, separado do texto de `reason` — o registro unificado
        // (`OptOutRecord`) distingue as duas coisas, ver `RecordOptOutInput.evidence`.
        evidence: detection.evidence ?? null,
      });
    }

    const marker = callMarker(data.callSid || 'sem-id');
    const existing = await prisma.activity.findFirst({
      where: { leadId, organizationId, observations: { contains: marker } },
    });
    if (existing) return 'duplicate';

    // Estado honesto do resultado — AMD/não-atendimento/número inválido/falha/timeout nunca
    // colapsam em "Concluida". ActivityStatus (schema) só tem Pendente/Em_andamento/Concluida/
    // Cancelada — sem um valor dedicado por estado, "Cancelada" é o único que não afirma
    // falsamente que houve conversa; o estado granular de verdade vai no texto da observação
    // (ver buildObservations) para quem olha a atividade conseguir distinguir os casos.
    const outcome = classifyCallOutcome({
      providerOutcome: data.outcome ?? data.status ?? null,
      durationSeconds: typeof data.durationSeconds === 'number' ? data.durationSeconds : null,
      text: (data.transcript ?? []).map((turn) => turn.content).join(' '),
    });
    const hadConversation = callResultedInConversation(outcome);

    await prisma.activity.create({
      data: {
        organizationId: lead.organizationId,
        leadId,
        type: 'Ligacao' as never,
        status: (hadConversation ? 'Concluida' : 'Cancelada') as never,
        owner: lead.owner || 'SDR IA',
        date: new Date(),
        observations: buildObservations(data),
        // organizationId é injetado pela extensão do Prisma a partir do requestContext (ver
        // TENANT_INJECTED_MODELS/src/lib/prisma.ts) — este é o único caso de injeção implícita
        // para Activity, citado no comentário do model em prisma/schema.prisma. TS não modela essa
        // injeção em runtime, daí o cast.
      } as unknown as Prisma.ActivityUncheckedCreateInput,
    });

    await prisma.timelineEvent.create({
      data: {
        type: 'activity',
        description:
          `SDR de voz ligou para o lead — ${data.outcome || data.status || 'resultado desconhecido'}.` +
          // O opt-out precisa aparecer no histórico que o SDR humano lê, não só na tabela
          // de bloqueio: é o que explica por que o lead parou de ser discado.
          (detection.optOut
            ? ' O lead pediu para não receber mais ligações; número bloqueado.'
            : ''),
        leadId,
      },
    });

    await prisma.lead.update({
      where: { id: leadId, organizationId },
      data: { lastInteraction: new Date() },
    });

    // Projeção estruturada do mesmo resultado, pra tela de atividade de voz (VoiceCallActivity
    // .tsx) conseguir listar/filtrar chamadas recentes sem precisar reabrir cada lead — mesmo
    // ponto de gravação usado pelo webhook legado da Bland (voiceResult.webhook.ts). O guard de
    // `existing` acima já garante que este trecho não roda duas vezes pra um mesmo call_id.
    await prisma.voiceCallLog.create({
      data: {
        organizationId,
        leadId,
        // `randomUUID()` (não um literal fixo tipo 'sem-id') quando o Hub não manda callSid — um
        // literal fixo colidiria com o índice único (organizationId, providerCallId) na segunda
        // chamada sem callSid da mesma organização, derrubando o webhook com erro de banco.
        providerCallId: data.callSid || randomUUID(),
        outcome,
        durationSeconds:
          typeof data.durationSeconds === 'number' ? Math.round(data.durationSeconds) : 0,
        summary: data.outcome || data.status || null,
        transcript:
          data.transcript && data.transcript.length > 0
            ? data.transcript.map((turn) => `${turn.role}: ${turn.content}`).join('\n')
            : null,
        recordingUrl: null,
      },
    });

    // Fallback automático para WhatsApp quando a ligação não resultou em conversa real — mesma
    // regra já aplicada no webhook legado da Bland (voiceResult.webhook.ts). Fica DEPOIS de toda
    // gravação de atividade/timeline e ANTES de qualquer retorno cedo por duplicidade (o guard de
    // `existing` acima já impede isto de rodar duas vezes na reentrega do mesmo call_id) —
    // portanto não há corrida possível com este mesmo webhook: o fallback só é avaliado depois
    // que o resultado real da ligação já é conhecido, nunca antes.
    const contactForWhatsApp = lead.contact as {
      whatsapp?: string | null;
      phone?: string | null;
    } | null;
    const currentFields = (lead.customFields as Record<string, unknown>) || {};
    let isOptedOutWhatsApp = Boolean(detection.optOut || currentFields.optOutWhatsApp);
    if (!isOptedOutWhatsApp && lead.contactId) {
      try {
        const optOutCheck = await checkOptOutStatus(lead.contactId, 'whatsapp', organizationId);
        if (optOutCheck.blocked) {
          isOptedOutWhatsApp = true;
        }
      } catch {
        // Falha de consulta não mascara estado local
      }
    }

    if (!hadConversation && !isOptedOutWhatsApp && contactForWhatsApp) {
      const whatsappNumber = contactForWhatsApp.whatsapp || contactForWhatsApp.phone;
      if (whatsappNumber) {
        try {
          await sendWhatsAppMessage(
            organizationId,
            whatsappNumber,
            'Olá! Tentamos contato agora pouco por telefone mas não conseguimos falar. Quando seria o melhor horário para conversarmos rapidamente?\n\n*Responda SAIR para não receber mais mensagens.*',
            undefined,
            {
              leadId,
              // PEND-135: fallback pós-chamada é envio proativo — exige consentimento opt-in.
              requireOptInConsent: true,
            },
          );
        } catch (err: any) {
          logger.warn(
            { err, leadId },
            'Falha ao disparar fallback de WhatsApp pós-ligação (Hub de voz)',
          );
        }
      }
    }

    // Onda 7, item 2 — ponte para o Copiloto Comercial IA (src/shared/contracts/
    // copilotoVoiceIngestion.contract.ts). Mesmo raciocínio do webhook legado
    // (voiceResult.webhook.ts): só quando houve conversa real e há transcrição, e nunca pode
    // derrubar este webhook (efeito colateral secundário) — sempre em try/catch, depois de todo o
    // registro real da ligação já ter acontecido acima.
    if (hadConversation && data.transcript && data.transcript.length > 0) {
      try {
        const copilotoVoiceIngestionPort = container.resolve<CopilotoVoiceIngestionPort>(
          'CopilotoVoiceIngestionPort',
        );
        await copilotoVoiceIngestionPort.ingestCallResult(organizationId, {
          providerCallId: data.callSid || 'sem-id',
          leadId,
          turns: data.transcript.map((turn) => ({
            speaker: turn.role === 'assistant' ? 'assistant' : 'lead',
            text: turn.content,
          })),
          durationSeconds: typeof data.durationSeconds === 'number' ? data.durationSeconds : 0,
          consent: detectRecordingConsent(data),
        });
      } catch (err: any) {
        logger.warn(
          { err, leadId, callSid: data.callSid },
          'Falha ao ingerir resultado da ligação no Copiloto Comercial IA (efeito secundário, não afeta o registro da ligação).',
        );
      }
    }

    const providerMessageId = data.callSid || 'sem-id';
    await resolveCadencePendingVoiceTouch(organizationId, leadId, providerMessageId, {
      result: hadConversation || data.status === 'completed' ? 'sent' : 'failed',
      error: data.outcome || data.status || null,
    });

    // Espelha atividade de voz no Bitrix24 (crm.activity.add)
    syncActivityToBitrix(organizationId, leadId, {
      type: 'call',
      subject: `Ligação SDR Birth Voices: ${hadConversation ? 'Conversa realizada' : 'Tentativa sem conversa'}`,
      description: `Estado: ${outcome}. Duração: ${data.durationSeconds || 0}s. Resumo: ${data.outcome || data.status || 'Sem resumo'}.`,
      completed: hadConversation,
      direction: 'outbound',
      durationSeconds:
        typeof data.durationSeconds === 'number' ? Math.round(data.durationSeconds) : 0,
    }).catch((err) => {
      logger.warn(
        { err, callSid: data.callSid, leadId },
        'Falha ao espelhar atividade de chamada de voz no Bitrix24.',
      );
    });

    return 'recorded';
  });
}

/**
 * Valida a assinatura contra o(s) segredo(s) certo(s) para este payload — ACH-06-01: antes desta
 * correção, TODA organização era validada contra um único segredo global do processo, e depois o
 * handler confiava cegamente no `organizationId` vindo do próprio payload. Quem tivesse o segredo
 * global podia forjar eventos para qualquer outra organização.
 *
 * Estratégia (mesmo espírito do `application_token` por conexão do Bitrix, `bitrix.webhook.ts`,
 * adaptado porque este webhook não tem um `connectionId` na URL — é uma rota única compartilhada
 * por todas as organizações):
 * 1. Extrai `organizationId` do payload — NÃO confiável ainda, só usado para escolher quais
 *    segredos tentar.
 * 2. Se essa organização tem VoiceHubConnection(s) com segredo próprio cadastrado, a assinatura
 *    TEM que bater contra um desses segredos — nunca cai para o segredo global (isso seria a
 *    mesma falha de novo, só que opcional). Só depois de bater é que o `organizationId` do
 *    payload passa a ser confiável (é o que prova que quem assinou este corpo conhece o segredo
 *    desta organização especificamente).
 * 3. Sem nenhuma conexão com segredo próprio para essa organização (ainda não migrou, ou nenhum
 *    `organizationId` reconhecível no payload), o único fallback aceitável é o segredo global —
 *    mesmo comportamento de antes desta correção, mas agora restrito a quem ainda não tem
 *    isolamento próprio.
 */
type AuthResult =
  | { ok: true; organizationId: string | null }
  // 'invalid-signature': existia pelo menos um segredo candidato (de conexão ou global) e nenhum
  // bateu — distinção preservada do comportamento pré-correção (401, não 503) para não perder
  // sinal operacional de "assinatura errada" vs. "webhook nunca configurado".
  // 'not-configured': nenhum segredo candidato existia pra tentar (organização sem conexão
  // própria E BIRTH_VOICES_WEBHOOK_SECRET ausente) — fail-closed, mesmo 503 de antes desta
  // correção.
  | { ok: false; reason: 'invalid-signature' | 'not-configured' };

async function resolveTrustedOrganizationId(
  rawBody: Buffer,
  signature: string | undefined,
  untrustedOrganizationId: string | null,
): Promise<AuthResult> {
  if (untrustedOrganizationId) {
    // bypassRls: nenhum tenant foi provado ainda nesta linha — só o organizationId (não
    // confiável) do payload, usado apenas para restringir a busca de segredos candidatos. Nada é
    // lido/escrito fora desta busca antes da assinatura bater.
    const orgConnections = await requestContext.run({ bypassRls: true }, () =>
      prisma.voiceHubConnection.findMany({
        where: { organizationId: untrustedOrganizationId, webhookSecret: { not: null } },
      }),
    );

    if (orgConnections.length > 0) {
      const matched = orgConnections.some((conn) =>
        isValidSignature(rawBody, signature, conn.webhookSecret as string),
      );
      if (!matched) return { ok: false, reason: 'invalid-signature' };
      // Só agora, com a assinatura validada contra um segredo específico desta organização, o
      // organizationId do payload é confiável.
      return { ok: true, organizationId: untrustedOrganizationId };
    }
  }

  // Nenhuma conexão com segredo próprio casou — cai para o segredo global do processo.
  const globalSecret = env.BIRTH_VOICES_WEBHOOK_SECRET;
  if (!globalSecret) return { ok: false, reason: 'not-configured' };
  if (!isValidSignature(rawBody, signature, globalSecret)) {
    return { ok: false, reason: 'invalid-signature' };
  }
  // Validado só contra o segredo global — organizationId do payload continua não confirmado por
  // uma conexão específica; quem chama decide de onde tirar o organizationId final (mesmo
  // comportamento desta rota antes da correção, restrito agora a quem não tem conexão própria).
  return { ok: true, organizationId: null };
}

async function handleWebhook(req: Request, res: Response): Promise<void> {
  // Sem assinatura não há o que validar, com ou sem segredo configurado: 401 antes de qualquer
  // verificação de configuração (evita 5xx e vazar estado de configuração a quem não assinou).
  const signature = req.header('x-birthvoices-signature');
  if (!signature) {
    res.status(401).json({ success: false, error: 'Assinatura ausente.' });
    return;
  }

  const rawBody = req.body;
  if (!Buffer.isBuffer(rawBody)) {
    if (isUnparsedEmptyBody(rawBody)) {
      res.status(400).json({ success: false, error: 'Corpo ausente.' });
      return;
    }
    logger.error(
      'Webhook do SDR de voz sem corpo bruto — a rota precisa ser montada antes do express.json().',
    );
    res.status(500).json({ success: false, error: 'Configuração de rota inválida.' });
    return;
  }

  const timestamp = req.header('x-birthvoices-timestamp') || req.header('x-timestamp');

  const tsValidation = validateWebhookTimestamp(timestamp);
  if (!tsValidation.valid) {
    logger.warn('Webhook rejeitado por timestamp inválido (Replay Protection)');
    res.status(401).json({ success: false, error: 'Timestamp inválido ou expirado.' });
    return;
  }

  // Parse "otimista": o resultado só é usado para (a) decidir qual segredo tentar e (b) responder
  // 400 depois que a assinatura já foi validada por algum segredo — nunca antes disso, e nunca
  // para decidir um efeito colateral sem a assinatura ter batido primeiro.
  let parsedEvent: { type?: string; data?: CallEndedData } | null = null;
  let parseError = false;
  try {
    parsedEvent = JSON.parse(rawBody.toString('utf8'));
  } catch {
    parseError = true;
  }

  const untrustedContext = (parsedEvent?.data?.context ?? {}) as Record<string, unknown>;
  const untrustedOrganizationId =
    typeof untrustedContext.organizationId === 'string' ? untrustedContext.organizationId : null;

  const authResult = await resolveTrustedOrganizationId(
    rawBody,
    signature,
    untrustedOrganizationId,
  );
  if (!authResult.ok) {
    if (authResult.reason === 'not-configured') {
      // Fail-closed: sem segredo de conexão para esta organização nem segredo global, não há
      // como distinguir o Hub de qualquer um que descubra esta URL.
      logger.error(
        { organizationId: untrustedOrganizationId },
        'Webhook do SDR de voz recebido, mas nenhum segredo (de conexão ou global) está configurado.',
      );
      res.status(503).json({ success: false, error: 'Webhook não configurado.' });
      return;
    }
    logger.warn(
      { organizationId: untrustedOrganizationId },
      'Webhook do SDR de voz com assinatura inválida — descartado.',
    );
    res.status(401).json({ success: false, error: 'Assinatura inválida.' });
    return;
  }

  if (parseError || !parsedEvent) {
    res.status(400).json({ success: false, error: 'Corpo não é JSON válido.' });
    return;
  }
  const event = parsedEvent;

  // A assinatura já é função do corpo cru — reenvio idêntico (retry legítimo ou captura repetida)
  // produz o mesmo fingerprint. Ver webhookReplayGuard.ts para o raciocínio completo.
  const replayCheck = await claimWebhookDelivery(
    'birth-voice',
    webhookDeliveryFingerprint(signature),
  );
  if (replayCheck === 'replay') {
    res.status(200).json({ success: true, outcome: 'duplicate-delivery' });
    return;
  }

  // Eventos que ainda não tratamos são aceitos de propósito: devolver erro faria o Hub reentregar
  // cinco vezes e mandar para a fila de mortos algo que nunca vamos querer.
  if (event.type !== 'agent.call.ended') {
    res.status(200).json({ success: true, ignored: event.type ?? null });
    return;
  }

  const data = event.data ?? {};
  const context = (data.context ?? {}) as Record<string, unknown>;
  // organizationId confiável: o já provado por um segredo específico de conexão (authResult),
  // com fallback pro que o payload declara SÓ quando a validação caiu no segredo global (mesmo
  // nível de confiança que esta rota tinha antes desta correção).
  const organizationId =
    authResult.organizationId ??
    (typeof context.organizationId === 'string' ? context.organizationId : null);
  const leadId = typeof context.leadId === 'string' ? context.leadId : null;

  if (!organizationId || !leadId) {
    // Ligação feita fora do Prospector (inbound, teste manual) — nada a registrar, e reentregar
    // não mudaria isso.
    res.status(200).json({ success: true, ignored: 'sem contexto de lead' });
    return;
  }

  try {
    const outcome = await recordCallResult(organizationId, leadId, data);
    if (outcome === 'lead-not-found') {
      logger.warn(
        { leadId, organizationId },
        'Webhook do SDR de voz para um lead inexistente nesta organização.',
      );
    }
    res.status(200).json({ success: true, outcome });
  } catch (error: any) {
    // 5xx aqui é proposital: o Hub reentrega com backoff, e o marcador de idempotência garante
    // que a reentrega não duplique a atividade caso a falha tenha sido depois da escrita.
    logger.error({ err: error, leadId }, 'Falha ao registrar resultado da ligação do SDR de voz.');
    res.status(500).json({ success: false, error: 'Falha ao registrar resultado.' });
  }
}

const router = Router();

// express.raw porque a assinatura HMAC é calculada sobre os bytes exatos do corpo. Esta rota é
// montada antes do express.json() global em server.ts.
router.post('/webhook', express.raw({ type: '*/*', limit: '1mb' }), handleWebhook);
router.all('/webhook', webhookPostOnly);

export const birthVoiceWebhookRoutes = router;
