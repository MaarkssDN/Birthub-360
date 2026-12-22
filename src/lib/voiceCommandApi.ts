/**
 * Cliente do endpoint autenticado de comandos de voz CRM
 * (POST /api/voice-commands). Squad 60 — Tito.
 * Sucesso só existe quando o servidor responde status 'executed' após o
 * commit real; 'needs_confirmation' exige decisão ativa do usuário na UI.
 */
export interface VoiceCommandApiResult {
  status: string;
  reason?: string;
  confirmationId?: string;
  type?: string;
}

const CRM_VOICE_PATTERNS = [
  /\bcriar?\s+(um\s+)?lead\b/i,
  /\bregistrar?\s+(atividade|ligação|ligacao)\b/i,
  /\bagendar?\s+(reunião|reuniao)\b/i,
  /\b(mover|atualizar|mudar)\b.*\b(estágio|estagio|etapa|deal|negócio|negocio)\b/i,
];

/** true quando a fala é comando CRM (servidor), não navegação local. */
export function isCrmVoiceCommand(transcript: string): boolean {
  return CRM_VOICE_PATTERNS.some((p) => p.test(transcript));
}

async function post(path: string, body: Record<string, unknown>): Promise<VoiceCommandApiResult> {
  const res = await fetch(path, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as VoiceCommandApiResult;
  if (!data.status) {
    return { status: 'failed', reason: `Servidor respondeu ${res.status} sem resultado.` };
  }
  return data;
}

export function sendVoiceCommand(transcript: string): Promise<VoiceCommandApiResult> {
  return post('/api/voice-commands', {
    transcript,
    commandId: globalThis.crypto?.randomUUID?.() ?? `vc-${Date.now()}`,
  });
}

export function decideVoiceConfirmation(
  confirmationId: string,
  decision: 'confirm' | 'cancel',
): Promise<VoiceCommandApiResult> {
  return post('/api/voice-commands/confirm', { confirmationId, decision });
}
