import { prisma } from '../../../lib/prisma.js';

/**
 * Detecta se o lead respondeu desde que a cadência começou (CYC-008, onda-19). Cobre os dois
 * canais com transporte de entrada real e persistência de mensagem por `leadId`: WhatsApp
 * (`WhatsAppMessage.direction === 'inbound'`) e, desde CYC-003 (onda 26), e-mail
 * (`EmailMessage.direction === 'inbound'`, gravado só para réplicas genuínas — bounce/auto-reply
 * nunca chega a virar linha, ver `src/features/integrations/email/emailReply.webhook.ts`). Voz
 * ainda não tem transporte de entrada persistido — uma cadência com toques de voz que recebe
 * resposta só por ligação não vai parar sozinha por esta checagem.
 *
 * DEBT-0008: `since` é o corte temporal OBRIGATÓRIO (tipo e runtime) — sem ele, uma resposta
 * ANTERIOR ao início do run (histórica, de uma cadência ou campanha passada) encerrava o run
 * novo no primeiro tick com `stopReason: 'lead-reply'`. Não existe mais modo "qualquer réplica
 * já registrada conta": quem chama passa `run.startedAt`/`enrolledAt`, e data inválida falha
 * fechado em vez de degradar para consulta sem corte.
 *
 * Campos temporais por modelo (schema.prisma): `WhatsAppMessage`/`EmailMessage` usam
 * `receivedAt` (não existe `createdAt`); `VoiceCallLog` usa `createdAt`.
 */
export async function hasLeadReplied(
  organizationId: string,
  leadId: string,
  since: Date,
): Promise<boolean> {
  if (!(since instanceof Date) || Number.isNaN(since.getTime())) {
    throw new Error(
      'hasLeadReplied exige `since` válido (corte temporal anti-resposta-histórica).',
    );
  }
  const receivedSince = { gte: since };
  const [inboundWhatsApp, inboundEmail, completedVoiceCall] = await Promise.all([
    prisma.whatsAppMessage.findFirst({
      where: {
        organizationId,
        leadId,
        direction: 'inbound',
        receivedAt: receivedSince,
      },
      select: { id: true },
    }),
    prisma.emailMessage.findFirst({
      where: {
        organizationId,
        leadId,
        direction: 'inbound',
        receivedAt: receivedSince,
      },
      select: { id: true },
    }),
    prisma.voiceCallLog.findFirst({
      where: {
        organizationId,
        leadId,
        outcome: { in: ['completed', 'conversa'] },
        createdAt: receivedSince,
      },
      select: { id: true },
    }),
  ]);
  return inboundWhatsApp !== null || inboundEmail !== null || completedVoiceCall !== null;
}
