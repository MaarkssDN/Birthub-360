import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ColdEmailCampaign } from '../cold-email.service.js';

/**
 * FIX-CADENCIAS-46 — cold email copiado (fullwidth/zero-width) não contorna
 * consentimento nem a trilha LGPD: a checagem de opt-out já limpa o sujeito,
 * mas a campanha crua gravava tenant/lead/e-mail fantasma, a chave de dedupe
 * em variante duplicava o disparo e legalBasis/assunto só-invisíveis passavam
 * como presentes.
 */
vi.mock('../../../../lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const sendEmailMock = vi.fn();
vi.mock('../../../../config/env.js', () => ({
  env: { SMTP_FROM: 'remetente@birthub.com.br', SMTP_USER: '' },
}));
vi.mock('../../../../lib/email/mailer.js', () => ({
  effectiveFromEmail: () => 'remetente@birthub.test',
  sendEmail: (...args: unknown[]) => sendEmailMock(...args),
  MailerNotConfiguredError: class MailerNotConfiguredError extends Error {},
}));

const isOptedOutMock = vi.fn();
vi.mock('../../../cadence/application/optOutService.js', () => ({
  isOptedOut: (...args: unknown[]) => isOptedOutMock(...args),
}));

vi.mock('../../../cadence/infra/PrismaOptOutRepository.js', () => ({
  prismaOptOutRepository: {},
}));

const resolveEmailStatusMock = vi.fn();
vi.mock('../enrichment/domainGuess.js', () => ({
  resolveEmailStatus: (...args: unknown[]) => resolveEmailStatusMock(...args),
}));

const emailMessageFindUniqueMock = vi.fn();
const emailMessageCreateMock = vi.fn();
const activityCreateMock = vi.fn();
const timelineEventCreateMock = vi.fn();
const leadFindFirstMock = vi.fn();
vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    emailMessage: {
      findUnique: (...args: unknown[]) => emailMessageFindUniqueMock(...args),
      create: (...args: unknown[]) => emailMessageCreateMock(...args),
    },
    activity: { create: (...args: unknown[]) => activityCreateMock(...args) },
    lead: { findFirst: (...args: unknown[]) => leadFindFirstMock(...args) },
    timelineEvent: { create: (...args: unknown[]) => timelineEventCreateMock(...args) },
  },
}));

const { sendColdEmail, sendColdEmailBatch } = await import('../cold-email.service');

beforeEach(() => {
  emailMessageFindUniqueMock.mockResolvedValue(null);
  emailMessageCreateMock.mockResolvedValue({ id: 'em-1' });
  activityCreateMock.mockResolvedValue({ id: 'act-1' });
  timelineEventCreateMock.mockResolvedValue({ id: 'tl-1' });
  leadFindFirstMock.mockResolvedValue({ id: 'lead-1' });
  isOptedOutMock.mockResolvedValue(false);
  resolveEmailStatusMock.mockResolvedValue('verified');
  sendEmailMock.mockResolvedValue({ messageId: '<smtp-1@mailer>' });
});

afterEach(() => {
  vi.clearAllMocks();
});

const baseCampaign: ColdEmailCampaign = {
  id: 'camp-1',
  targetEmail: 'contato@empresa.com.br',
  subject: 'Assunto',
  body: 'Corpo',
  status: 'draft',
  legalBasis: 'legitimate_interest',
  dataSource: 'apollo',
  organizationId: 'org-1',
};

describe('FIX-CADENCIAS-46 — cold email copiado', () => {
  it('campanha em variante consulta opt-out, envia e persiste na forma limpa', async () => {
    const result = await sendColdEmail({
      ...baseCampaign,
      id: 'ｃａｍｐ-１​',
      targetEmail: 'Ｃｏｎｔａｔｏ＠Ｅｍｐｒｅｓａ．ｃｏｍ．ｂｒ',
      organizationId: 'ｏｒｇ-１﻿',
      leadId: 'ｌｅａｄ-１​',
      legalBasis: 'ｌｅｇｉｔｉｍａｔｅ_ｉｎｔｅｒｅｓｔ' as ColdEmailCampaign['legalBasis'],
      dataSource: 'ａｐｏｌｌｏ​',
    });

    expect(result).toBe(true);
    expect(isOptedOutMock).toHaveBeenCalledWith(
      expect.anything(),
      'org-1',
      expect.objectContaining({ leadId: 'lead-1', email: 'contato@empresa.com.br' }),
      'email',
    );
    expect(resolveEmailStatusMock).toHaveBeenCalledWith('contato@empresa.com.br');
    expect(sendEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'contato@empresa.com.br' }),
    );
    // Dedupe/persistência na forma limpa: retentativa limpa casa a mesma chave.
    expect(emailMessageFindUniqueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId_providerMessageId: {
            organizationId: 'org-1',
            providerMessageId: 'cold-email:camp-1:contato@empresa.com.br',
          },
        },
      }),
    );
    expect(emailMessageCreateMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org-1',
        providerMessageId: 'cold-email:camp-1:contato@empresa.com.br',
        toEmail: 'contato@empresa.com.br',
        leadId: 'lead-1',
      }),
    });
    expect(activityCreateMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org-1',
        leadId: 'lead-1',
        observations: expect.stringContaining('Base legal (LGPD): legitimate_interest'),
      }),
    });
  });

  it('legalBasis/dataSource só-invisíveis ou fora do domínio não disparam', async () => {
    for (const patch of [
      { legalBasis: '​﻿' as ColdEmailCampaign['legalBasis'] },
      { legalBasis: 'inventada' as ColdEmailCampaign['legalBasis'] },
      { dataSource: '​' },
    ]) {
      const result = await sendColdEmail({ ...baseCampaign, ...patch });
      expect(result).toBe(false);
    }
    expect(isOptedOutMock).not.toHaveBeenCalled();
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it('assunto/corpo/e-mail/tenant só-invisíveis não disparam nem consultam fantasma', async () => {
    for (const patch of [
      { subject: '​﻿' },
      { body: '­' },
      { targetEmail: '​' },
      { organizationId: '​﻿' },
    ]) {
      const result = await sendColdEmail({ ...baseCampaign, ...patch });
      expect(result).toBe(false);
    }
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it('lote: tenant só-invisível é invalid e suprimido em variante segue suprimido limpo', async () => {
    isOptedOutMock.mockResolvedValueOnce(true);
    const batch = await sendColdEmailBatch([
      { ...baseCampaign, id: 'ｃａｍｐ-２', organizationId: 'ｏｒｇ-１' },
      { ...baseCampaign, id: 'camp-3', organizationId: '​﻿' },
    ]);

    expect(batch.results).toEqual(
      expect.arrayContaining([
        { campaignId: 'camp-2', outcome: 'opt-out-suppressed' },
        { campaignId: 'camp-3', outcome: 'invalid' },
      ]),
    );
    expect(batch.suppressedCount).toBe(1);
    expect(sendEmailMock).not.toHaveBeenCalled();
  });
});
