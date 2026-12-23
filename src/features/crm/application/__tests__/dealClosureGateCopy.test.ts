import { describe, expect, it, vi } from 'vitest';
import {
  evaluateDealClosure,
  isDeterministicCloseEvent,
} from '../../../../shared/domain/dealClosure.js';
import {
  type DealClosureEvidencePort,
  ensureDealClosureAllowed,
  ensureManualDealClosureAllowed,
} from '../dealClosureGate.js';

/**
 * FIX-PIPELINES-60: artefato de cópia (fullwidth/zero-width) no gate de
 * fechamento para a etapa ganha — `ａｉ-`/zero-width contornava o bloqueio de
 * gatilho automatizado, evidência só-invisível passava no trim e ids em
 * variante consultavam/gravavam registro fantasma.
 */
function makePort(noteId = 'note-1') {
  return {
    createConfirmationNote: vi.fn().mockResolvedValue({ id: noteId }),
    saveDealClosureEvent: vi.fn().mockResolvedValue(undefined),
  } as unknown as DealClosureEvidencePort & {
    createConfirmationNote: ReturnType<typeof vi.fn>;
    saveDealClosureEvent: ReturnType<typeof vi.fn>;
  };
}

describe('dealClosureGate — variante de cópia (FIX-PIPELINES-60)', () => {
  it('rejeita gatilho automatizado em variante antes de criar evidência', async () => {
    for (const actorUserId of ['ａｉ-agente1', 'a\u200bi-agente1', 'ai－agente1', '\u200b\ufeff']) {
      const port = makePort();
      await expect(
        ensureManualDealClosureAllowed(port, {
          organizationId: 'org-1',
          leadId: 'lead-1',
          actorUserId,
        }),
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(port.createConfirmationNote).not.toHaveBeenCalled();
      expect(port.saveDealClosureEvent).not.toHaveBeenCalled();
    }
  });

  it('confirmação manual em variante casa ids limpos na nota e no evento', async () => {
    const port = makePort('ｎｏｔｅ-１');

    await ensureManualDealClosureAllowed(port, {
      organizationId: 'ｏｒｇ-１\u200b',
      leadId: '\ufeffｌｅａｄ-１',
      actorUserId: 'ｕｓｅｒ-４２',
    });

    expect(port.createConfirmationNote).toHaveBeenCalledWith({
      organizationId: 'org-1',
      leadId: 'lead-1',
      authorUserId: 'user-42',
    });
    expect(port.saveDealClosureEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        leadId: 'lead-1',
        evidenceRef: 'note-1',
        triggeredBy: 'user-42',
      }),
    );
  });

  it('evidência existente em variante casa a forma limpa; só-invisível não fecha', async () => {
    const port = makePort();

    const event = await ensureDealClosureAllowed(port, {
      organizationId: 'ｏｒｇ-１',
      leadId: 'ｌｅａｄ-１',
      type: 'ｓｉｇｎａｔｕｒｅ＿ｃｏｍｐｌｅｔｅｄ' as never,
      evidenceRef: 'ｓｉｇ-４２\u200b',
      triggeredBy: 'ｗｅｂｈｏｏｋ：ｇｏｖｂｒ',
    });
    expect(event).toMatchObject({
      organizationId: 'org-1',
      leadId: 'lead-1',
      type: 'signature_completed',
      evidenceRef: 'sig-42',
      triggeredBy: 'webhook:govbr',
    });

    await expect(
      ensureDealClosureAllowed(port, {
        organizationId: 'org-1',
        leadId: 'lead-1',
        type: 'payment_confirmed',
        evidenceRef: '\u200b\ufeff',
        triggeredBy: 'webhook:stripe',
      }),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: expect.stringContaining('missing-evidence'),
    });
    expect(port.saveDealClosureEvent).toHaveBeenCalledTimes(1);
  });

  it('domínio direto: variante de IA/evidência invisível rejeita, válida limpa', () => {
    const base = {
      organizationId: 'org-1',
      leadId: 'lead-1',
      type: 'manual_crm_confirmation',
      evidenceRef: 'note-1',
      triggeredBy: 'user-42',
    };
    expect(isDeterministicCloseEvent({ ...base, triggeredBy: 'ｂｏｔ-１' })).toBe(false);
    expect(isDeterministicCloseEvent({ ...base, evidenceRef: '\u200b' })).toBe(false);
    const result = evaluateDealClosure(
      { ...base, organizationId: 'ｏｒｇ-１', triggeredBy: 'ｕｓｅｒ-４２' },
      () => 'event-1',
      new Date('2026-12-22T12:00:00Z'),
    );
    expect(result.accepted).toBe(true);
    expect(result.event).toMatchObject({ organizationId: 'org-1', triggeredBy: 'user-42' });
  });
});
