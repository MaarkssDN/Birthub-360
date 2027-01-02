import { beforeEach, describe, expect, it, vi } from 'vitest';

const envMock = vi.hoisted(() => ({
  AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS: undefined as string | undefined,
}));

vi.mock('../../../config/env.js', () => ({ env: envMock }));

vi.mock('../../middlewares/errorHandler.js', () => ({
  AppError: class AppError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number) {
      super(message);
      this.statusCode = statusCode;
    }
  },
}));

import {
  assertPiiExternalConsent,
  hasPiiExternalConsent,
  PiiConsentRequiredError,
} from '../aiPiiConsent.service.js';

describe('hasPiiExternalConsent (LGPD fail-closed)', () => {
  beforeEach(() => {
    envMock.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = undefined;
  });

  it('nega sem organização, mesmo com curinga', () => {
    envMock.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = '*';
    expect(hasPiiExternalConsent(null)).toBe(false);
    expect(hasPiiExternalConsent(undefined)).toBe(false);
    expect(hasPiiExternalConsent('')).toBe(false);
  });

  it('nega com lista ausente, vazia ou só espaços', () => {
    expect(hasPiiExternalConsent('org-1')).toBe(false);
    envMock.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = '';
    expect(hasPiiExternalConsent('org-1')).toBe(false);
    envMock.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = '   ';
    expect(hasPiiExternalConsent('org-1')).toBe(false);
  });

  it('libera só organização listada, com espaços e duplicados tolerados', () => {
    envMock.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = ' org-1 , org-2,org-1,, ';
    expect(hasPiiExternalConsent('org-1')).toBe(true);
    expect(hasPiiExternalConsent('org-2')).toBe(true);
    expect(hasPiiExternalConsent('org-3')).toBe(false);
  });

  it('ID é case-sensitive e sem casamento por substring', () => {
    envMock.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = 'Org-360,org-3600';
    expect(hasPiiExternalConsent('org-360')).toBe(false);
    expect(hasPiiExternalConsent('360')).toBe(false);
    expect(hasPiiExternalConsent('Org-360')).toBe(true);
  });

  it('curinga só vale sozinho: * e all liberam, misturado na lista não', () => {
    envMock.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = '*';
    expect(hasPiiExternalConsent('qualquer')).toBe(true);
    envMock.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = ' all ';
    expect(hasPiiExternalConsent('qualquer')).toBe(true);
    envMock.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = '*,org-1';
    expect(hasPiiExternalConsent('qualquer')).toBe(false);
    expect(hasPiiExternalConsent('org-1')).toBe(true);
    envMock.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = 'ALL';
    expect(hasPiiExternalConsent('qualquer')).toBe(false);
  });

  it('assert lança PiiConsentRequiredError 403 sem base legal e passa com ela', () => {
    expect(() => assertPiiExternalConsent('org-1')).toThrow(PiiConsentRequiredError);
    try {
      assertPiiExternalConsent(null);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(PiiConsentRequiredError);
      expect((error as PiiConsentRequiredError).statusCode).toBe(403);
    }
    envMock.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = 'org-1';
    expect(() => assertPiiExternalConsent('org-1')).not.toThrow();
  });
});
