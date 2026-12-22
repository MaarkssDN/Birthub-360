import { describe, expect, it } from 'vitest';
import { loadCadenceRateLimitPolicy } from '../application/rateLimitConfig.js';
import {
  type CadenceRateLimitPort,
  evaluateRateLimitForUpcomingTouch,
} from '../application/rateLimitService.js';
import type { CadenceRunState } from '../domain/cadence.js';
import {
  decideRateLimitBlock,
  extractEmailDomain,
  isChannelSpacingLimited,
} from '../domain/rateLimit.js';
import { InMemoryCadenceRateLimitPort } from '../infra/InMemoryCadenceRateLimitPort.js';
import { InMemoryCadenceRunRepository } from '../infra/InMemoryCadenceRunRepository.js';

/**
 * FIX-CADENCIAS-47 — artefato de cópia (fullwidth/zero-width/BOM) no rate limit
 * de cadência consultava tenant/lead/canal/domínio fantasma: contagem zero,
 * limite por contato/domínio/espaçamento furado e titular inundado de toques
 * apesar da trava anti-spam (consentimento R626-2, sem bypass).
 */

const NOW = new Date('2026-08-03T12:00:00Z');

function recordingPort(count: number) {
  const calls: Array<[string, string, string?]> = [];
  const port: CadenceRateLimitPort = {
    async countSentTouchesForContact(organizationId, leadId) {
      calls.push(['count', organizationId, leadId]);
      return count;
    },
    async countDistinctEmailRecipientsForDomain(
      organizationId,
      emailDomain,
      _since,
      _until,
      leadId,
    ) {
      calls.push(['domain', organizationId, `${emailDomain}:${leadId}`]);
      return { distinctRecipientsToday: 20, currentLeadAlreadyCounted: false };
    },
    async findLastSentTouch(organizationId, leadId) {
      calls.push(['last', organizationId, leadId]);
      return null;
    },
  };
  return { port, calls };
}

describe('rate limit copiado não fura a trava (FIX-CADENCIAS-47)', () => {
  it('tenant/lead/canal/e-mail em variante consultam a forma limpa e bloqueiam no limite', async () => {
    const { port, calls } = recordingPort(3);
    const result = await evaluateRateLimitForUpcomingTouch(port, {
      organizationId: 'ｏｒｇ-１\ufeff',
      leadId: 'ｌｅａｄ-１\u200b',
      email: 'Ｍａｒｉａ＠Ｅｍｐｒｅｓａ．ｃｏｍ．ｂｒ',
      channel: 'ｅｍaｉｌ' as never,
      now: NOW,
    });
    expect(result).toBe('contact-rate-limit');
    expect(calls).toContainEqual(['count', 'org-1', 'lead-1']);
    expect(calls).toContainEqual(['domain', 'org-1', 'empresa.com.br:lead-1']);
  });

  it('tenant ou canal só-invisível é fail-closed sem consultar fantasma', async () => {
    const { port, calls } = recordingPort(0);
    await expect(
      evaluateRateLimitForUpcomingTouch(port, {
        organizationId: '\u200b\ufeff',
        leadId: 'lead-1',
        email: null,
        channel: 'whatsapp',
        now: NOW,
      }),
    ).resolves.toBe('contact-rate-limit');
    await expect(
      evaluateRateLimitForUpcomingTouch(port, {
        organizationId: 'org-1',
        leadId: 'lead-1',
        email: null,
        channel: '\u200b' as never,
        now: NOW,
      }),
    ).resolves.toBe('contact-rate-limit');
    expect(calls).toEqual([]);
  });

  it('domínio, espaçamento e decisão de domínio casam a forma limpa', () => {
    expect(extractEmailDomain('Ｍａｒｉａ＠Ｅｍｐｒｅｓａ．ｃｏｍ．ｂｒ')).toBe('empresa.com.br');
    expect(extractEmailDomain('\u200b')).toBeNull();
    // Mesmo canal em variante não é "canal diferente"; canal distinto em variante espaça.
    expect(
      isChannelSpacingLimited(
        'whatsapp',
        { channel: 'ｗｈａｔｓａｐｐ' as never, attemptedAt: new Date(NOW.getTime() - 5 * 60_000) },
        NOW,
      ),
    ).toBe(false);
    expect(
      isChannelSpacingLimited(
        'ｅｍaｉｌ' as never,
        { channel: 'whatsapp', attemptedAt: new Date(NOW.getTime() - 5 * 60_000) },
        NOW,
      ),
    ).toBe(true);
    expect(
      decideRateLimitBlock({
        channel: 'ｅｍaｉｌ' as never,
        sentTouchesInWindow: 0,
        domainCheck: { distinctRecipientsToday: 20, currentLeadAlreadyCounted: false },
        lastTouch: null,
        now: NOW,
      }),
    ).toBe('domain-rate-limit');
  });

  it('porta em memória conta run legado em variante sem duplicar destinatário', async () => {
    const runRepo = new InMemoryCadenceRunRepository();
    const legacyRun = {
      id: 'run-1',
      organizationId: 'ｏｒｇ-１\ufeff',
      leadId: 'ｌｅａｄ-１\u200b',
      sequenceId: 'seq-1',
      status: 'completed',
      currentTouchOrder: 2,
      stopReason: null,
      startedAt: NOW,
      lastTouchAt: NOW,
      pausedAt: null,
      stoppedAt: NOW,
      createdBy: null,
      attempts: [
        {
          touchOrder: 1,
          attemptNumber: 1,
          channel: 'ｅｍaｉｌ',
          attemptedAt: NOW,
          result: 'ｓｅｎｔ',
        },
      ],
    } as unknown as CadenceRunState;
    runRepo.seed(legacyRun);
    runRepo.seed({ ...legacyRun, id: 'run-2', organizationId: 'org-1', leadId: 'lead-1' });
    const port = new InMemoryCadenceRateLimitPort(runRepo, () => 'maria@empresa.com.br');
    const since = new Date(NOW.getTime() - 3_600_000);
    await expect(port.countSentTouchesForContact('org-1', 'lead-1', since, NOW)).resolves.toBe(2);
    await expect(
      port.countDistinctEmailRecipientsForDomain('org-1', 'empresa.com.br', since, NOW, 'lead-1'),
    ).resolves.toEqual({ distinctRecipientsToday: 1, currentLeadAlreadyCounted: true });
    await expect(port.findLastSentTouch('org-1', 'lead-1')).resolves.toEqual({
      channel: 'email',
      attemptedAt: NOW,
    });
  });

  it('env da política com dígitos fullwidth casa o valor; só-invisível cai no default', () => {
    const policy = loadCadenceRateLimitPolicy({
      CADENCE_RATE_LIMIT_MAX_TOUCHES_PER_CONTACT: '５\u200b',
      CADENCE_RATE_LIMIT_CONTACT_WINDOW_HOURS: '\u200b',
    } as NodeJS.ProcessEnv);
    expect(policy.maxTouchesPerContactWindow).toBe(5);
    expect(policy.contactWindowHours).toBe(24);
  });
});
