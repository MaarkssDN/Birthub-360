import { beforeEach, describe, expect, it } from 'vitest';
import type { CadenceChannel, OptOutRepository, OptOutSubject } from '../domain/optOut.js';
import { InMemoryOptOutRepository } from '../infra/InMemoryOptOutRepository.js';
import { checkCadenceStartEligibility } from './cadenceEligibility.js';
import type { LeadSubjectResolver } from './cadenceService.js';
import { recordOptOut } from './optOutService.js';

/**
 * FIX-CADENCIAS-54 — artefato de cópia (fullwidth/zero-width) na elegibilidade
 * de início/retomada: canal em variante duplicava consulta e voltava cru no
 * `blockedChannel`; lista vazia/só-inreconhecível devolvia elegível sem
 * consultar opt-out nenhum (bypass R626-2); sujeito resolvido sem leadId
 * perdia o opt-out registrado só por leadId.
 */

const ORG = 'org-1';
const LEAD_ID = 'lead-1';

function depsFor(repo: OptOutRepository, subject: OptOutSubject) {
  const subjectResolver: LeadSubjectResolver = { resolve: async () => subject };
  return { optOutRepo: repo, subjectResolver };
}

describe('checkCadenceStartEligibility — cópia (FIX-CADENCIAS-54)', () => {
  let repo: InMemoryOptOutRepository;

  beforeEach(() => {
    repo = new InMemoryOptOutRepository();
  });

  it('canal em variante bloqueia e blockedChannel volta na forma limpa', async () => {
    await recordOptOut(repo, {
      organizationId: ORG,
      scope: 'whatsapp',
      subject: { leadId: LEAD_ID },
      originChannel: 'whatsapp',
    });

    const result = await checkCadenceStartEligibility(
      depsFor(repo, { leadId: LEAD_ID }),
      ORG,
      LEAD_ID,
      ['ｗｈａｔｓａｐｐ' as CadenceChannel],
    );

    expect(result.eligible).toBe(false);
    expect(result.blockedChannel).toBe('whatsapp');
  });

  it('canais duplicados nas duas grafias consultam uma única vez', async () => {
    let probes = 0;
    const countingRepo: OptOutRepository = {
      create: (r) => repo.create(r),
      findMatches: async (org, subject) => {
        probes += 1;
        return repo.findMatches(org, subject);
      },
      list: (org, limit) => repo.list(org, limit),
    };

    const result = await checkCadenceStartEligibility(
      depsFor(countingRepo, { leadId: LEAD_ID }),
      ORG,
      LEAD_ID,
      ['email', 'ｅｍaｉｌ' as CadenceChannel, 'whatsapp'],
    );

    expect(result.eligible).toBe(true);
    expect(probes).toBe(2);
  });

  it('lista vazia ou só-inreconhecível não prova elegibilidade (fail-closed)', async () => {
    await recordOptOut(repo, {
      organizationId: ORG,
      scope: 'global',
      subject: { leadId: LEAD_ID },
      originChannel: 'manual',
    });

    const empty = await checkCadenceStartEligibility(
      depsFor(repo, { leadId: LEAD_ID }),
      ORG,
      LEAD_ID,
      [],
    );
    expect(empty.eligible).toBe(false);
    expect(empty.blockedChannel).toBeNull();

    const unknown = await checkCadenceStartEligibility(
      depsFor(repo, { leadId: LEAD_ID }),
      ORG,
      LEAD_ID,
      ['ｓｍｓ' as CadenceChannel, '​' as CadenceChannel],
    );
    expect(unknown.eligible).toBe(false);
    expect(unknown.blockedChannel).toBeNull();
  });

  it('sujeito resolvido sem leadId não perde opt-out registrado só por leadId', async () => {
    await recordOptOut(repo, {
      organizationId: ORG,
      scope: 'email',
      subject: { leadId: LEAD_ID },
      originChannel: 'email',
    });

    const result = await checkCadenceStartEligibility(
      depsFor(repo, { leadId: '​', email: null, phoneE164: null }),
      'ｏｒｇ-1',
      'ｌｅａｄ-1',
      ['email'],
    );

    expect(result.eligible).toBe(false);
    expect(result.blockedChannel).toBe('email');
  });
});
