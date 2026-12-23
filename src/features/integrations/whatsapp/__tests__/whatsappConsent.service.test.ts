import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * PEND-135 — prova unitária do consentimento opt-in de WhatsApp
 * (src/features/integrations/whatsapp/whatsappConsent.service.ts): resolução de contato por
 * tenant, grant/revogação em `Contact.customFields.whatsappOptIn` e a ponte com a cadeia de
 * auditoria (`consentAuditChain`). Prisma e a cadeia são mockados — nenhuma chamada real de
 * banco/rede acontece aqui.
 */

const contactFindFirstMock = vi.fn();
const contactUpdateMock = vi.fn().mockResolvedValue({});
const leadFindFirstMock = vi.fn();

vi.mock('../../../../../src/lib/prisma.js', () => ({
  prisma: {
    contact: {
      findFirst: (...args: unknown[]) => contactFindFirstMock(...args),
      update: (...args: unknown[]) => contactUpdateMock(...args),
    },
    lead: {
      findFirst: (...args: unknown[]) => leadFindFirstMock(...args),
    },
  },
}));

const findContactByPhoneMock = vi.fn();
vi.mock('../../../../../src/features/integrations/whatsapp/whatsappContactLookup.js', () => ({
  findContactByPhone: (...args: unknown[]) => findContactByPhoneMock(...args),
}));

const recordConsentMock = vi.fn().mockResolvedValue({ id: 'evt-1' });
const revokeConsentMock = vi.fn().mockResolvedValue({ id: 'rev-1' });
vi.mock('../../../../../src/lib/security/consentChainFactory.js', () => ({
  consentAuditChain: {
    recordConsent: (...args: unknown[]) => recordConsentMock(...args),
    revokeConsent: (...args: unknown[]) => revokeConsentMock(...args),
  },
}));

vi.mock('../../../../../src/lib/logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const {
  hasWhatsAppOptIn,
  isWhatsAppOptInActive,
  recordWhatsAppOptIn,
  revokeWhatsAppOptIn,
  WHATSAPP_OPT_IN_TERMS_VERSION,
} = await import('../../../../../src/features/integrations/whatsapp/whatsappConsent.service');

const ORG = 'org-consent-1';

function grantedCustomFields(overrides: Record<string, unknown> = {}) {
  return {
    whatsappOptIn: {
      grantedAt: '2026-11-30T12:00:00.000Z',
      source: 'manual_record',
      termsVersion: WHATSAPP_OPT_IN_TERMS_VERSION,
      grantedByUserId: 'user-1',
      revokedAt: null,
      ...overrides,
    },
    otherField: 'preservado',
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  contactUpdateMock.mockResolvedValue({});
  recordConsentMock.mockResolvedValue({ id: 'evt-1' });
  revokeConsentMock.mockResolvedValue({ id: 'rev-1' });
});

describe('isWhatsAppOptInActive — regra pura do estado', () => {
  it('ativo somente com grantedAt e sem revokedAt', () => {
    expect(isWhatsAppOptInActive(grantedCustomFields())).toBe(true);
    expect(isWhatsAppOptInActive(grantedCustomFields({ revokedAt: '2026-12-01T00:00:00Z' }))).toBe(
      false,
    );
    expect(isWhatsAppOptInActive({ whatsappOptIn: { source: 'x' } })).toBe(false);
    expect(isWhatsAppOptInActive(null)).toBe(false);
    expect(isWhatsAppOptInActive({})).toBe(false);
    expect(isWhatsAppOptInActive('não-objeto')).toBe(false);
  });
});

describe('hasWhatsAppOptIn — checagem de envio', () => {
  it('resolve por leadId → lead.contactId e devolve true com consentimento ativo', async () => {
    leadFindFirstMock.mockResolvedValue({ contactId: 'contact-1' });
    contactFindFirstMock.mockResolvedValue({ customFields: grantedCustomFields() });

    await expect(hasWhatsAppOptIn(ORG, { leadId: 'lead-1' })).resolves.toBe(true);
    expect(leadFindFirstMock).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'lead-1', organizationId: ORG } }),
    );
  });

  it('resolve por contactId direto validando o tenant', async () => {
    contactFindFirstMock
      .mockResolvedValueOnce({ id: 'contact-9' }) // resolveContactId
      .mockResolvedValueOnce({ customFields: grantedCustomFields() }); // hasWhatsAppOptIn

    await expect(hasWhatsAppOptIn(ORG, { contactId: 'contact-9' })).resolves.toBe(true);
    expect(contactFindFirstMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ where: { id: 'contact-9', organizationId: ORG } }),
    );
  });

  it('resolve por telefone via findContactByPhone (matcher cego existente)', async () => {
    findContactByPhoneMock.mockResolvedValue({ id: 'contact-7', email: null });
    contactFindFirstMock.mockResolvedValue({ customFields: grantedCustomFields() });

    await expect(hasWhatsAppOptIn(ORG, { phoneE164: '+5511999990000' })).resolves.toBe(true);
    expect(findContactByPhoneMock).toHaveBeenCalledWith(ORG, expect.any(String));
  });

  it('fail-closed: sem contato resolvível devolve false', async () => {
    leadFindFirstMock.mockResolvedValue({ contactId: null });
    findContactByPhoneMock.mockResolvedValue(null);

    await expect(hasWhatsAppOptIn(ORG, { leadId: 'lead-x' })).resolves.toBe(false);
  });

  it('destino manda: número de outro contato sem grant bloqueia mesmo com lead consentido', async () => {
    // O número de destino resolve para contact-2 (revogado); o lead apontaria para um
    // contato consentido — o grant do lead NÃO pode autorizar envio ao número de outra pessoa.
    findContactByPhoneMock.mockResolvedValue({ id: 'contact-2', email: null });
    contactFindFirstMock.mockResolvedValue({
      customFields: grantedCustomFields({ revokedAt: '2026-12-01T00:00:00Z' }),
    });

    await expect(
      hasWhatsAppOptIn(ORG, { leadId: 'lead-1', phoneE164: '+5511988887777' }),
    ).resolves.toBe(false);
    expect(leadFindFirstMock).not.toHaveBeenCalled();
  });

  it('fail-closed: consentimento revogado devolve false', async () => {
    leadFindFirstMock.mockResolvedValue({ contactId: 'contact-1' });
    contactFindFirstMock.mockResolvedValue({
      customFields: grantedCustomFields({ revokedAt: '2026-12-01T00:00:00Z' }),
    });

    await expect(hasWhatsAppOptIn(ORG, { leadId: 'lead-1' })).resolves.toBe(false);
  });
});

describe('recordWhatsAppOptIn — grant', () => {
  it('grava whatsappOptIn em customFields preservando os demais campos e anexa evento na cadeia', async () => {
    leadFindFirstMock.mockResolvedValue({ contactId: 'contact-1' });
    contactFindFirstMock.mockResolvedValue({ customFields: { outro: 'campo' } });

    const result = await recordWhatsAppOptIn(ORG, {
      leadId: 'lead-1',
      source: 'verbal_confirmed',
      channel: 'phone_call',
      manifestedAt: '2026-12-01T10:00:00Z',
      grantedByUserId: 'user-1',
    });

    expect(result).toEqual({ recorded: true, contactId: 'contact-1' });
    expect(contactUpdateMock).toHaveBeenCalledTimes(1);
    const updateArgs = contactUpdateMock.mock.calls[0][0] as {
      where: { id: string };
      data: { customFields: Record<string, unknown> };
    };
    // FIX-LEADS-TENANT-4: update autocontido no tenant.
    expect(updateArgs.where).toEqual({ id: 'contact-1', organizationId: ORG });
    expect(updateArgs.data.customFields.outro).toBe('campo');
    const optIn = updateArgs.data.customFields.whatsappOptIn as Record<string, unknown>;
    expect(optIn.source).toBe('verbal_confirmed');
    expect(optIn.channel).toBe('phone_call');
    expect(optIn.manifestedAt).toBe('2026-12-01T10:00:00Z');
    expect(optIn.termsVersion).toBe(WHATSAPP_OPT_IN_TERMS_VERSION);
    expect(optIn.grantedByUserId).toBe('user-1');
    expect(typeof optIn.grantedAt).toBe('string');
    expect(optIn.revokedAt).toBeNull();

    expect(recordConsentMock).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: ORG,
        purpose: 'WHATSAPP_OPT_IN',
        termsVersion: WHATSAPP_OPT_IN_TERMS_VERSION,
      }),
    );
    expect(revokeConsentMock).not.toHaveBeenCalled();
  });

  it('re-grant com consentimento já ativo NÃO duplica evento CONSENT na cadeia', async () => {
    contactFindFirstMock
      .mockResolvedValueOnce({ id: 'contact-1' }) // resolveContactId (contactId direto)
      .mockResolvedValueOnce({ customFields: grantedCustomFields() }); // leitura para update

    const result = await recordWhatsAppOptIn(ORG, {
      contactId: 'contact-1',
      source: 'verbal_confirmed',
      channel: 'phone_call',
      manifestedAt: '2026-12-01T10:00:00Z',
    });

    expect(result.recorded).toBe(true);
    expect(recordConsentMock).not.toHaveBeenCalled();
    // Mas o customFields foi atualizado (ex.: novo grantedAt/source).
    expect(contactUpdateMock).toHaveBeenCalledTimes(1);
  });

  it('re-grant após revogação volta a deixar o consentimento ativo (revokedAt limpo)', async () => {
    contactFindFirstMock.mockResolvedValueOnce({ id: 'contact-1' }).mockResolvedValueOnce({
      customFields: grantedCustomFields({ revokedAt: '2026-12-01T00:00:00Z' }),
    });

    await recordWhatsAppOptIn(ORG, {
      contactId: 'contact-1',
      source: 'verbal_confirmed',
      channel: 'phone_call',
      manifestedAt: '2026-12-01T10:00:00Z',
    });

    const optIn = (
      contactUpdateMock.mock.calls[0][0] as {
        data: { customFields: { whatsappOptIn: Record<string, unknown> } };
      }
    ).data.customFields.whatsappOptIn;
    expect(optIn.revokedAt).toBeNull();
    // Estava revogado → não é "já ativo" → novo evento CONSENT na cadeia.
    expect(recordConsentMock).toHaveBeenCalledTimes(1);
  });

  it('sem contato resolvível devolve contact_not_found e não escreve nada', async () => {
    leadFindFirstMock.mockResolvedValue({ contactId: null });
    findContactByPhoneMock.mockResolvedValue(null);

    const result = await recordWhatsAppOptIn(ORG, {
      leadId: 'lead-inexistente',
      source: 'verbal_confirmed',
      channel: 'phone_call',
      manifestedAt: '2026-12-01T10:00:00Z',
    });

    expect(result).toEqual({ recorded: false, contactId: null, reason: 'contact_not_found' });
    expect(contactUpdateMock).not.toHaveBeenCalled();
    expect(recordConsentMock).not.toHaveBeenCalled();
  });

  it('contactId explícito inexistente no tenant NÃO cai para leadId/telefone', async () => {
    contactFindFirstMock.mockResolvedValue(null); // contactId não resolve neste tenant
    leadFindFirstMock.mockResolvedValue({ contactId: 'contact-1' });

    const result = await recordWhatsAppOptIn(ORG, {
      contactId: 'contact-de-outro-tenant',
      leadId: 'lead-1',
      phoneE164: '+5511999990000',
      source: 'verbal_confirmed',
      channel: 'phone_call',
      manifestedAt: '2026-12-01T10:00:00Z',
    });

    expect(result).toEqual({ recorded: false, contactId: null, reason: 'contact_not_found' });
    expect(leadFindFirstMock).not.toHaveBeenCalled();
    expect(findContactByPhoneMock).not.toHaveBeenCalled();
    expect(contactUpdateMock).not.toHaveBeenCalled();
  });
});

describe('recordWhatsAppOptIn — evidência e cadeia (R626-3/R626-6)', () => {
  it('sem evidência da manifestação do titular não grava grant', async () => {
    const result = await recordWhatsAppOptIn(ORG, {
      contactId: 'contact-1',
      source: 'manual_record',
      grantedByUserId: 'user-1',
    });
    expect(result).toEqual({ recorded: false, contactId: null, reason: 'evidence_required' });
    expect(contactUpdateMock).not.toHaveBeenCalled();
    expect(recordConsentMock).not.toHaveBeenCalled();
  });

  it('falha da cadeia de auditoria é fail-closed: grant não é ativado', async () => {
    contactFindFirstMock
      .mockResolvedValueOnce({ id: 'contact-1' })
      .mockResolvedValueOnce({ customFields: {} });
    recordConsentMock.mockRejectedValueOnce(new Error('chain down'));
    const result = await recordWhatsAppOptIn(ORG, {
      contactId: 'contact-1',
      source: 'verbal_confirmed',
      channel: 'phone_call',
      manifestedAt: '2026-12-01T10:00:00Z',
    });
    expect(result).toEqual({
      recorded: false,
      contactId: 'contact-1',
      reason: 'audit_chain_failed',
    });
    expect(contactUpdateMock).not.toHaveBeenCalled();
  });
});

describe('revokeWhatsAppOptIn — revogação', () => {
  it('marca revokedAt preservando grantedAt/source e registra REVOCATION na cadeia', async () => {
    leadFindFirstMock.mockResolvedValue({ contactId: 'contact-1' });
    contactFindFirstMock.mockResolvedValue({ customFields: grantedCustomFields() });

    const result = await revokeWhatsAppOptIn(ORG, { leadId: 'lead-1' });

    expect(result).toEqual({ recorded: true, contactId: 'contact-1' });
    const optIn = (
      contactUpdateMock.mock.calls[0][0] as {
        data: { customFields: { whatsappOptIn: Record<string, unknown> } };
      }
    ).data.customFields.whatsappOptIn;
    expect(typeof optIn.revokedAt).toBe('string');
    expect(optIn.grantedAt).toBe('2026-11-30T12:00:00.000Z');
    expect(optIn.source).toBe('manual_record');

    expect(revokeConsentMock).toHaveBeenCalledWith(
      ORG,
      expect.any(String),
      'TITULAR_REQUEST',
      undefined,
      expect.anything(),
    );
  });

  it('sem consentimento ativo devolve not_found sem escrever nem chamar a cadeia', async () => {
    leadFindFirstMock.mockResolvedValue({ contactId: 'contact-1' });
    contactFindFirstMock.mockResolvedValue({ customFields: {} });

    const result = await revokeWhatsAppOptIn(ORG, { leadId: 'lead-1' });

    expect(result).toEqual({ recorded: false, contactId: 'contact-1', reason: 'not_found' });
    expect(contactUpdateMock).not.toHaveBeenCalled();
    expect(revokeConsentMock).not.toHaveBeenCalled();
  });

  it('sem contato resolvível devolve contact_not_found', async () => {
    leadFindFirstMock.mockResolvedValue(null);
    findContactByPhoneMock.mockResolvedValue(null);

    const result = await revokeWhatsAppOptIn(ORG, { leadId: 'lead-x', phoneE164: null });

    expect(result.recorded).toBe(false);
    expect(result.reason).toBe('contact_not_found');
  });
});

describe('FIX-CADENCIAS-40 — consentimento copiado', () => {
  it('tenant/lead/telefone copiados resolvem o contato limpo e chave legada variante conta', async () => {
    leadFindFirstMock.mockResolvedValue({ contactId: 'contact-1' });
    contactFindFirstMock.mockResolvedValue({
      customFields: {
        ｗｈａｔｓａｐｐＯｐｔＩｎ: {
          ｇｒａｎｔｅｄＡｔ: '2026-11-30T12:00:00.000Z',
          ｒｅｖｏｋｅｄＡｔ: '\u200b\ufeff',
        },
      },
    });

    await expect(
      hasWhatsAppOptIn('ｏｒｇ-ｃｏｎｓｅｎｔ-１\u200b', {
        leadId: 'ｌｅａｄ-１\ufeff',
        phoneE164: '（１１） ９９９９９-００００',
      }),
    ).resolves.toBe(true);
    expect(leadFindFirstMock).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'lead-1', organizationId: ORG } }),
    );
  });

  it('tenant só-invisível não consulta fantasma e devolve fail-closed', async () => {
    await expect(hasWhatsAppOptIn('\u200b\ufeff', { leadId: 'lead-1' })).resolves.toBe(false);
    expect(leadFindFirstMock).not.toHaveBeenCalled();
    expect(contactFindFirstMock).not.toHaveBeenCalled();
  });
});
