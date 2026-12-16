import { prisma } from '../../../lib/prisma.js';
import { assertLeadInTenant } from '../../../lib/tenantFkGuard.js';
import type { MeetingConfirmationNotePort } from '../application/scheduleMeeting.js';

/** CYC-004 (onda 27) — mesmo padrão de `PrismaDealClosureGate.createConfirmationNote`: a Note é a
 * evidência real e auditável de que um humano confirmou o horário, nunca um resumo gerado por IA. */

function formatRange(start: Date, end: Date): string {
  const fmt = (d: Date) => d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  return `${fmt(start)} até ${fmt(end)}`;
}

export const prismaMeetingConfirmationNotePort: MeetingConfirmationNotePort = {
  async createConfirmationNote({
    organizationId,
    leadId,
    authorUserId,
    scheduledStart,
    scheduledEnd,
  }) {
    // O port recebe organizationId mas o ignorava: a Note (FK simples leadId)
    // nasceria em lead de outra organização se um chamador novo não filtrasse.
    await assertLeadInTenant(organizationId, leadId);
    const note = await prisma.note.create({
      data: {
        leadId,
        author: authorUserId,
        content: `Reunião comercial confirmada manualmente para ${formatRange(scheduledStart, scheduledEnd)}.`,
      },
      select: { id: true },
    });
    return { id: note.id };
  },
};
