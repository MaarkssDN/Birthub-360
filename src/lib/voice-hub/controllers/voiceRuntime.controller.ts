import type { Request, Response } from 'express';
import { z } from 'zod';
import { voiceRuntimeSchema } from '../validators/index.js';
import {
  getVoiceRuntimeConfig,
  saveVoiceRuntimeConfig,
  resetVoiceRuntimeConfig,
} from '../services/settingService.js';
import { sessionManager } from '../../voice-runtime/SessionManager.js';
import type { AgentRuntimeConfig } from '../../voice-runtime/types.js';

const DEFAULT_RUNTIME_CONFIG: AgentRuntimeConfig = {
  providerStt: 'whisper',
  providerLlm: 'OpenAI',
  providerTts: 'Voicebox',
  model: 'gpt-4o',
  fallbacks: ['Anthropic', 'GoogleGemini'],
  timeoutMs: 15000,
  retryCount: 3,
  temperature: 0.2,
  silenceThresholdMs: 800,
  speed: 1.0,
  bargeInEnabled: true,
  streamingEnabled: true,
};

function requireOrganizationId(req: Request, res: Response): string | undefined {
  const organizationId = req.organizationId;

  if (!organizationId) {
    res.status(401).json({ error: 'Organization context is required.' });
    return undefined;
  }

  return organizationId;
}

export async function getVoiceRuntimeHandler(req: Request, res: Response) {
  const organizationId = requireOrganizationId(req, res);
  if (!organizationId) return;

  const config = await getVoiceRuntimeConfig(organizationId, req.voiceHubUser!.id);
  return res.json({ config });
}

export async function createVoiceRuntimeHandler(req: Request, res: Response) {
  const organizationId = requireOrganizationId(req, res);
  if (!organizationId) return;

  const parsed = voiceRuntimeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const config = await saveVoiceRuntimeConfig(
    organizationId,
    req.voiceHubUser!.id,
    parsed.data.config,
    false,
  );

  return res.json({ success: true, config });
}

export async function updateVoiceRuntimeHandler(req: Request, res: Response) {
  const organizationId = requireOrganizationId(req, res);
  if (!organizationId) return;

  const parsed = voiceRuntimeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const config = await saveVoiceRuntimeConfig(
    organizationId,
    req.voiceHubUser!.id,
    parsed.data.config,
    true,
  );

  return res.json({ success: true, config });
}

export async function resetVoiceRuntimeHandler(req: Request, res: Response) {
  const organizationId = requireOrganizationId(req, res);
  if (!organizationId) return;

  await resetVoiceRuntimeConfig(organizationId, req.voiceHubUser!.id);
  return res.json({
    success: true,
    message: 'Configurações de voz restauradas ao padrão.',
  });
}

// configOverrides é entrada do cliente sobre o runtime de voz: allowlist
// estrita espelhando AgentRuntimeConfig, com tipos e faixas. Sem isto,
// qualquer chave/tipo/faixa entrava direto na sessão (provider numérico,
// temperature 99, timeout negativo, chaves inventadas).
const configOverridesSchema = z
  .object({
    providerStt: z.string().trim().min(1).max(100).optional(),
    providerLlm: z.string().trim().min(1).max(100).optional(),
    providerTts: z.string().trim().min(1).max(100).optional(),
    model: z.string().trim().min(1).max(200).optional(),
    fallbacks: z.array(z.string().trim().min(1).max(100)).max(10).optional(),
    timeoutMs: z.number().int().min(1000).max(120000).optional(),
    retryCount: z.number().int().min(0).max(10).optional(),
    temperature: z.number().min(0).max(2).optional(),
    silenceThresholdMs: z.number().int().min(0).max(10000).optional(),
    speed: z.number().min(0.25).max(4).optional(),
    bargeInEnabled: z.boolean().optional(),
    streamingEnabled: z.boolean().optional(),
  })
  .strict();

// agentId/callerId são a identidade da sessão (ownership, consentimento,
// webhook pós-chamada): obrigatórios e reais. Sem defaults placeholder —
// identidade fabricada (agent_default/caller_web) mascarava cliente que
// não informou quem é o agente nem quem ligou.
const createVoiceSessionSchema = z.object({
  agentId: z
    .string({ error: 'agentId é obrigatório.' })
    .trim()
    .min(1, 'agentId é obrigatório.')
    .max(200),
  callerId: z
    .string({ error: 'callerId é obrigatório.' })
    .trim()
    .min(1, 'callerId é obrigatório.')
    .max(200),
  configOverrides: configOverridesSchema.optional(),
});

export async function createVoiceSessionHandler(req: Request, res: Response) {
  const organizationId = requireOrganizationId(req, res);
  if (!organizationId) return;

  const parsed = createVoiceSessionSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const { agentId, callerId, configOverrides } = parsed.data;
  const runtimeConfig: AgentRuntimeConfig = {
    ...DEFAULT_RUNTIME_CONFIG,
    ...(configOverrides || {}),
  };

  const session = sessionManager.createSession(agentId, callerId, runtimeConfig, organizationId);

  await sessionManager.startSession(session.sessionId);

  return res.json({
    success: true,
    session: {
      sessionId: session.sessionId,
      agentId: session.agentId,
      callerId: session.callerId,
      status: session.status,
    },
  });
}

export async function interactVoiceSessionHandler(req: Request, res: Response) {
  const organizationId = requireOrganizationId(req, res);
  if (!organizationId) return;

  const sessionId = String(req.params.sessionId);
  const { text } = req.body || {};

  // text é o turno do usuário que entra no histórico e vai ao provider:
  // só string não-vazia. Objeto/número truthy passava na checagem de
  // presença e contaminava histórico/provider com valor não-textual.
  if (!sessionId || typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'sessionId e text (string não-vazia) são obrigatórios.' });
  }

  const session = sessionManager.getSession(sessionId);
  if (!session || session.tenantId !== organizationId) {
    return res.status(404).json({ error: 'Sessão não encontrada para esta organização.' });
  }

  const outcome = await sessionManager.handleUserText(sessionId, text);
  const updatedSession = sessionManager.getSession(sessionId);
  const detectedIntents = sessionManager.getSessionIntents(sessionId);

  // Só turno respondido é sucesso. Os demais desfechos eram declarados
  // success:true com a sessão em Error e nenhuma resposta do assistente.
  if (outcome === 'discarded') {
    // Sessão em encerramento (aguardando o turno em execução) não aceita
    // turno novo: declarar sucesso aqui perderia a mensagem em silêncio.
    return res.status(409).json({ error: 'Sessão em encerramento: texto não processado.' });
  }
  if (outcome === 'consent_missing') {
    return res.status(403).json({
      error:
        'Consentimento de IA não registrado para esta organização: texto não enviado ao provider.',
      status: updatedSession?.status,
      history: updatedSession?.history,
      detectedIntents,
    });
  }
  if (outcome === 'empty_response' || outcome === 'error') {
    return res.status(502).json({
      error:
        outcome === 'empty_response'
          ? 'Provider de voz respondeu sem texto: nenhuma resposta gerada.'
          : 'Falha ao processar o turno de voz.',
      status: updatedSession?.status,
      history: updatedSession?.history,
      detectedIntents,
    });
  }

  return res.json({
    success: true,
    status: updatedSession?.status,
    history: updatedSession?.history,
    detectedIntents,
  });
}

export async function endVoiceSessionHandler(req: Request, res: Response) {
  const organizationId = requireOrganizationId(req, res);
  if (!organizationId) return;

  const sessionId = String(req.params.sessionId);
  if (!sessionId) {
    return res.status(400).json({ error: 'sessionId é obrigatório.' });
  }

  const session = sessionManager.getSession(sessionId);
  if (!session || session.tenantId !== organizationId) {
    return res.status(404).json({ error: 'Sessão não encontrada para esta organização.' });
  }

  // Aguarda o turno em execução concluir antes de declarar a sessão
  // finalizada: o webhook call.completed sai com histórico/duração finais.
  await sessionManager.endSession(sessionId);

  // Follow-ups pós-chamada e webhook call.completed são despachados de
  // forma assíncrona no encerramento: afirmar que já foram processados
  // declararia um desfecho que ainda não aconteceu (e pode falhar,
  // registrado em observabilidade).
  return res.json({
    success: true,
    message: 'Sessão de voz finalizada.',
  });
}
