import { describe, expect, it, vi } from 'vitest';
import type { OptOutRecord, OptOutRepository } from '../../../../shared/domain/optOut.js';
import { sendEmailWithOptOutGuard } from '../emailOptOutGuard.js';

function record(partial: Partial<OptOutRecord>): OptOutRecord {
  return {
    id: 'rec-1',
    organizationId: 'org-1',
    scope: 'email',
    leadId: null,
    email: 'titular@example.com',
    phoneE164: null,
    originChannel: 'manual',
    reason: null,
    evidence: null,
    requestedBy: null,
    createdAt: new Date('2026-12-13T00:00:00Z'),
    ...partial,
  };
}

function repoWith(records: OptOutRecord[]): OptOutRepository {
  return {
    create: vi.fn(async () => {
      throw new Error('não usado');
    }),
    // Espelha o contrato do adaptador: só registros da MESMA organização que casam.
    findMatches: vi.fn(async (organizationId, subject) =>
      records.filter(
        (r) =>
          r.organizationId === organizationId &&
          ((r.email !== null && r.email === subject.email) ||
            (r.leadId !== null && r.leadId === subject.leadId)),
      ),
    ),
    list: vi.fn(async () => records),
  };
}

const INPUT = { organizationId: 'org-1', toEmail: 'Titular@Example.com ' };

describe('sendEmailWithOptOutGuard', () => {
  it('bloqueia envio a quem optou por sair do e-mail nesta organização, sem chamar o transporte', async () => {
    const send = vi.fn(async () => 'message-id');
    const outcome = await sendEmailWithOptOutGuard(INPUT, {
      send,
      optOutRepo: repoWith([record({})]),
    });
    expect(outcome).toEqual({ status: 'blocked_opt_out' });
    expect(send).not.toHaveBeenCalled();
  });

  it('opt-out global também bloqueia; opt-out só de WhatsApp não bloqueia e-mail', async () => {
    const send = vi.fn(async () => 'message-id');
    await expect(
      sendEmailWithOptOutGuard(INPUT, {
        send,
        optOutRepo: repoWith([record({ scope: 'global' })]),
      }),
    ).resolves.toEqual({ status: 'blocked_opt_out' });
    await expect(
      sendEmailWithOptOutGuard(INPUT, {
        send,
        optOutRepo: repoWith([record({ scope: 'whatsapp' })]),
      }),
    ).resolves.toEqual({ status: 'sent', result: 'message-id' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('isolamento tenant: opt-out em outra organização não bloqueia nesta', async () => {
    const send = vi.fn(async () => 'message-id');
    const outcome = await sendEmailWithOptOutGuard(INPUT, {
      send,
      optOutRepo: repoWith([record({ organizationId: 'org-2' })]),
    });
    expect(outcome).toEqual({ status: 'sent', result: 'message-id' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('casa por leadId mesmo com e-mail diferente', async () => {
    const send = vi.fn(async () => 'message-id');
    const outcome = await sendEmailWithOptOutGuard(
      { organizationId: 'org-1', toEmail: 'outro@example.com', leadId: 'lead-9' },
      { send, optOutRepo: repoWith([record({ email: null, leadId: 'lead-9' })]) },
    );
    expect(outcome).toEqual({ status: 'blocked_opt_out' });
    expect(send).not.toHaveBeenCalled();
  });

  it('fail-closed: consulta de opt-out falhando bloqueia sem enviar', async () => {
    const send = vi.fn(async () => 'message-id');
    const repo = repoWith([]);
    repo.findMatches = vi.fn(async () => {
      throw new Error('banco indisponível');
    });
    const outcome = await sendEmailWithOptOutGuard(INPUT, { send, optOutRepo: repo });
    expect(outcome).toEqual({ status: 'blocked_check_failed' });
    expect(send).not.toHaveBeenCalled();
  });

  it('entrada inválida não consulta nem envia', async () => {
    const send = vi.fn(async () => 'message-id');
    const repo = repoWith([]);
    await expect(
      sendEmailWithOptOutGuard(
        { organizationId: ' ', toEmail: 'a@example.com' },
        { send, optOutRepo: repo },
      ),
    ).resolves.toEqual({ status: 'invalid' });
    expect(send).not.toHaveBeenCalled();
    expect(repo.findMatches).not.toHaveBeenCalled();
  });

  it('destinatario composto (lista/display-name) e invalido: nao consulta nem envia (G4 B1)', async () => {
    const send = vi.fn(async () => 'message-id');
    const repo = repoWith([record({})]);
    for (const toEmail of [
      'equipe@example.com, titular@example.com',
      'equipe@example.com,titular@example.com',
      'Titular <titular@example.com>',
      'titular@example.com,',
      'titular@example.com;',
    ]) {
      await expect(
        sendEmailWithOptOutGuard({ organizationId: 'org-1', toEmail }, { send, optOutRepo: repo }),
      ).resolves.toEqual({ status: 'invalid' });
    }
    expect(send).not.toHaveBeenCalled();
    expect(repo.findMatches).not.toHaveBeenCalled();
  });
});
