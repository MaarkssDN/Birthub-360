import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../src/lib/api.js', () => ({
  api: {
    post: vi.fn().mockResolvedValue({ id: 'bug-1', status: 'OPEN' }),
  },
}));

vi.mock('../../../../src/lib/clientLogger.js', () => ({
  getRecentLogs: vi.fn().mockReturnValue([]),
}));

import { api } from '../../../../src/lib/api.js';
import { bugReportApi, sanitizeReportUrl } from '../../../../src/features/bug-reports/bugReport.api.js';

describe('bugReport.api', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('sanitizeReportUrl', () => {
    it('remove ?token= e outros parâmetros sensíveis preservando parâmetros seguros', () => {
      const url = 'https://app.birthhub360.com.br/crm?tab=leads&token=secret-jwt-123&view=kanban';
      const sanitized = sanitizeReportUrl(url);
      expect(sanitized).toBe('https://app.birthhub360.com.br/crm?tab=leads&view=kanban');
      expect(sanitized).not.toContain('token=');
      expect(sanitized).not.toContain('secret-jwt-123');
    });

    it('remove access_token, refresh_token, code, apiKey e fragmento sensível', () => {
      const url =
        'https://app.birthhub360.com.br/auth/callback?code=oauth-123&access_token=abc&apiKey=key-9#access_token=frag';
      const sanitized = sanitizeReportUrl(url);
      expect(sanitized).toBe('https://app.birthhub360.com.br/auth/callback');
    });

    it('aplica fallback regex seguro se a URL for inválida', () => {
      const malformed = '/relative/path?token=leaked-123&safe=1';
      const sanitized = sanitizeReportUrl(malformed);
      expect(sanitized).not.toContain('leaked-123');
      expect(sanitized).toContain('safe=1');
    });
  });

  describe('bugReportApi.create', () => {
    it('envia contexto com URL sanitizada sem ?token=', async () => {
      const originalHref = window.location.href;
      window.history.replaceState({}, '', '/crm?token=sensitive-token-xyz&filter=active');

      try {
        await bugReportApi.create({
          title: 'Erro ao salvar',
          description: 'Botão não responde',
          severity: 'HIGH',
          brand: 'prospector',
        });

        expect(api.post).toHaveBeenCalledTimes(1);
        const [, body] = (api.post as ReturnType<typeof vi.fn>).mock.calls[0] as [
          string,
          { context: { url: string } },
        ];
        expect(body.context.url).not.toContain('sensitive-token-xyz');
        expect(body.context.url).not.toContain('token=');
        expect(body.context.url).toContain('filter=active');
      } finally {
        window.history.replaceState({}, '', originalHref);
      }
    });
  });
});
