import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  findUniqueMock,
  updateManyMock,
  updateMock,
  contactFindFirstMock,
  auditCreateMock,
  exportContactDataMock,
  eraseContactMock,
  revokeConsentMock,
  sendEmailMock,
} = vi.hoisted(() => ({
  findUniqueMock: vi.fn(),
  updateManyMock: vi.fn(),
  updateMock: vi.fn(),
  contactFindFirstMock: vi.fn(),
  auditCreateMock: vi.fn(),
  exportContactDataMock: vi.fn(),
  eraseContactMock: vi.fn(),
  revokeConsentMock: vi.fn(),
  sendEmailMock: vi.fn(),
}));

vi.mock('@/config/env.js', () => ({
  env: { LANDING_LEAD_ORGANIZATION_ID: 'org-dsr-test', PUBLIC_BASE_URL: '' },
}));

vi.mock('@/lib/async-context.js', () => ({
  requestContext: { run: (_ctx: unknown, fn: () => unknown) => fn() },
}));

vi.mock('@/lib/crypto/piiIndex.js', () => ({
  contactEmailIndex: () => 'email-index-1',
}));

vi.mock('@/lib/crypto/secretFields.js', () => ({
  encryptField: (value: string) => `enc:${value}`,
  decryptField: () => 'titular@example.com',
}));

vi.mock('@/lib/prisma.js', () => ({
  prisma: {
    dataSubjectRequest: {
      findUnique: findUniqueMock,
      updateMany: updateManyMock,
      update: updateMock,
    },
    contact: { findFirst: contactFindFirstMock },
    auditLog: { create: auditCreateMock },
  },
}));

vi.mock('@/lib/security/auditSanitizer.js', () => ({
  sanitizeAuditPayload: (payload: unknown) => payload,
}));

vi.mock('@/lib/security/consentChainFactory.js', () => ({
  consentAuditChain: { revokeConsent: revokeConsentMock },
}));

vi.mock('@/lib/email/mailer.js', () => ({
  MailerNotConfiguredError: class MailerNotConfiguredError extends Error {},
  sendEmail: sendEmailMock,
}));

vi.mock('../lgpd.service.js', () => ({
  lgpdService: {
    exportContactData: exportContactDataMock,
    eraseContact: eraseContactMock,
  },
}));

import { DsrInvalidTokenError, verifyDataSubjectRequest } from '../dsrRequest.service.js';

const TOKEN = 'token-de-uso-unico';
const TOKEN_HASH = createHash('sha256').update(TOKEN).digest('hex');

function pendingRequest() {
  return {
    id: 'dsr-1',
    organizationId: 'org-dsr-test',
    protocol: 'DSR-AAAA-BBBB-CCCC',
    rightType: 'ERASURE',
    status: 'PENDING_VERIFICATION',
    emailEncrypted: 'enc:titular@example.com',
    emailIndex: 'email-index-1',
    verificationTokenHash: TOKEN_HASH,
    verificationExpiresAt: new Date(Date.now() + 60_000),
  };
}

describe('verifyDataSubjectRequest — claim atômico do token (P1-B)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.LANDING_LEAD_ORGANIZATION_ID = 'org-dsr-test';
    findUniqueMock.mockResolvedValue(pendingRequest());
    contactFindFirstMock.mockResolvedValue({ id: 'contact-1' });
    updateMock.mockResolvedValue({});
    auditCreateMock.mockResolvedValue({});
    eraseContactMock.mockResolvedValue({});
    sendEmailMock.mockResolvedValue(undefined);
  });

  it('reivindica o token atomicamente antes de executar o direito', async () => {
    updateManyMock.mockResolvedValue({ count: 1 });

    const result = await verifyDataSubjectRequest({
      protocol: 'DSR-AAAA-BBBB-CCCC',
      token: TOKEN,
    });

    expect(result.status).toBe('COMPLETED');
    expect(updateManyMock).toHaveBeenCalledWith({
      where: {
        id: 'dsr-1',
        organizationId: 'org-dsr-test',
        status: 'PENDING_VERIFICATION',
        verificationTokenHash: TOKEN_HASH,
      },
      data: {
        status: 'IN_PROGRESS',
        verificationTokenHash: null,
        verifiedAt: expect.any(Date),
      },
    });
    // Claim antes da execução do direito.
    expect(updateManyMock.mock.invocationCallOrder[0]).toBeLessThan(
      eraseContactMock.mock.invocationCallOrder[0],
    );
    expect(eraseContactMock).toHaveBeenCalledTimes(1);
  });

  it('chamada concorrente que perde o claim não executa o direito', async () => {
    updateManyMock.mockResolvedValue({ count: 0 });

    await expect(
      verifyDataSubjectRequest({ protocol: 'DSR-AAAA-BBBB-CCCC', token: TOKEN }),
    ).rejects.toBeInstanceOf(DsrInvalidTokenError);

    expect(eraseContactMock).not.toHaveBeenCalled();
    expect(exportContactDataMock).not.toHaveBeenCalled();
    expect(revokeConsentMock).not.toHaveBeenCalled();
  });

  it('falha na execução não devolve o token: fica IN_PROGRESS para o DPO', async () => {
    updateManyMock.mockResolvedValue({ count: 1 });
    eraseContactMock.mockRejectedValue(new Error('falha no expurgo'));

    await expect(
      verifyDataSubjectRequest({ protocol: 'DSR-AAAA-BBBB-CCCC', token: TOKEN }),
    ).rejects.toThrow('falha no expurgo');

    expect(updateMock).toHaveBeenCalledWith({
      where: { id: 'dsr-1' },
      data: {
        status: 'IN_PROGRESS',
        contactId: 'contact-1',
        resultSummary: { error: 'execution_failed' },
      },
    });
  });
});
