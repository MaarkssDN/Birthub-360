import { beforeEach, describe, expect, it, vi } from 'vitest';

const generateAuthUrlMock = vi.fn(
  (_opts: { state: string }) => 'https://accounts.google.com/o/oauth2/v2/auth?mock=1',
);
const getTokenMock = vi.fn();
const setCredentialsMock = vi.fn();
const refreshAccessTokenMock = vi.fn();

vi.mock('google-auth-library', () => {
  class MockOAuth2Client {
    generateAuthUrl = generateAuthUrlMock;
    getToken = getTokenMock;
    setCredentials = setCredentialsMock;
    refreshAccessToken = refreshAccessTokenMock;
  }
  return { OAuth2Client: MockOAuth2Client };
});

let mockedEnv: Record<string, unknown> = {};
vi.mock('@/config/env', () => ({
  get env() {
    return mockedEnv;
  },
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    googleWorkspaceConnection: {
      upsert: vi.fn(),
      findUnique: vi.fn(),
      deleteMany: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const CONFIGURED_ENV = {
  GOOGLE_CLIENT_ID: 'client-id',
  GOOGLE_CLIENT_SECRET: 'client-secret',
  PUBLIC_BASE_URL: 'https://app.birthhub360.com.br',
  BETTER_AUTH_SECRET: 'segredo-de-teste',
};

const ORG = 'org-1';

beforeEach(() => {
  vi.clearAllMocks();
  mockedEnv = { ...CONFIGURED_ENV };
});

describe('getGoogleAuthUrl / verifyState', () => {
  it('lança GoogleNotConfiguredError sem GOOGLE_CLIENT_ID/SECRET', async () => {
    mockedEnv = { PUBLIC_BASE_URL: 'https://app.birthhub360.com.br', BETTER_AUTH_SECRET: 'x' };
    const { getGoogleAuthUrl, GoogleNotConfiguredError } = await import('../google.service.js');

    expect(() => getGoogleAuthUrl(ORG)).toThrow(GoogleNotConfiguredError);
  });

  it('lança GoogleNotConfiguredError sem PUBLIC_BASE_URL', async () => {
    mockedEnv = { GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', BETTER_AUTH_SECRET: 'x' };
    const { getGoogleAuthUrl, GoogleNotConfiguredError } = await import('../google.service.js');

    expect(() => getGoogleAuthUrl(ORG)).toThrow(GoogleNotConfiguredError);
  });

  it('gera a URL real com escopos de Gmail/Calendar e access_type offline', async () => {
    const { getGoogleAuthUrl } = await import('../google.service.js');

    const url = getGoogleAuthUrl(ORG);

    expect(url).toBe('https://accounts.google.com/o/oauth2/v2/auth?mock=1');
    expect(generateAuthUrlMock).toHaveBeenCalledWith(
      expect.objectContaining({
        access_type: 'offline',
        prompt: 'consent',
        scope: expect.arrayContaining([
          'https://www.googleapis.com/auth/gmail.readonly',
          'https://www.googleapis.com/auth/calendar.events',
          'openid',
          'email',
        ]),
      }),
    );
  });

  it('o state assinado só é válido para o mesmo organizationId', async () => {
    const { getGoogleAuthUrl, verifyState } = await import('../google.service.js');
    getGoogleAuthUrl(ORG);
    const [[{ state }]] = generateAuthUrlMock.mock.calls.map((call) => call);

    expect(verifyState(state, ORG)).toBe(true);
    expect(verifyState(state, 'org-outro')).toBe(false);
  });

  it('rejeita um state adulterado', async () => {
    const { getGoogleAuthUrl, verifyState } = await import('../google.service.js');
    getGoogleAuthUrl(ORG);
    const [[{ state }]] = generateAuthUrlMock.mock.calls.map((call) => call);

    expect(verifyState(`${state}x`, ORG)).toBe(false);
  });
});

describe('processGoogleCallback', () => {
  it('persiste a conexão e devolve o e-mail da conta conectada', async () => {
    getTokenMock.mockResolvedValue({
      tokens: {
        access_token: 'at-1',
        refresh_token: 'rt-1',
        scope: 'a b',
        expiry_date: Date.now() + 3600_000,
      },
    });
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ email: 'comercial@birthhub360.com.br' }), { status: 200 }),
      );
    const { prisma } = await import('@/lib/prisma');
    const { processGoogleCallback } = await import('../google.service.js');

    const result = await processGoogleCallback(ORG, 'auth-code');

    expect(result).toEqual({ email: 'comercial@birthhub360.com.br' });
    expect(prisma.googleWorkspaceConnection.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: ORG },
      }),
    );
    fetchMock.mockRestore();
  });

  it('lança quando o Google não devolve refresh_token', async () => {
    getTokenMock.mockResolvedValue({ tokens: { access_token: 'at-1' } });
    const { processGoogleCallback } = await import('../google.service.js');

    await expect(processGoogleCallback(ORG, 'auth-code')).rejects.toThrow(/refresh_token/);
  });
});

describe('getGoogleStatus', () => {
  it('devolve connected=false quando não há conexão', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue(null);
    const { getGoogleStatus } = await import('../google.service.js');

    expect(await getGoogleStatus(ORG)).toEqual({
      connected: false,
      email: null,
      hasCalendarWriteScope: false,
    });
  });

  it('devolve connected=true com o e-mail e hasCalendarWriteScope=true quando o escopo inclui calendar.events', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue({
      email: 'comercial@birthhub360.com.br',
      scope: 'https://www.googleapis.com/auth/calendar.events',
    } as never);
    const { getGoogleStatus } = await import('../google.service.js');

    expect(await getGoogleStatus(ORG)).toEqual({
      connected: true,
      email: 'comercial@birthhub360.com.br',
      hasCalendarWriteScope: true,
    });
  });

  it('devolve hasCalendarWriteScope=false quando a conexão só tem o escopo antigo (calendar.readonly)', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue({
      email: 'comercial@birthhub360.com.br',
      scope: 'https://www.googleapis.com/auth/calendar.readonly',
    } as never);
    const { getGoogleStatus } = await import('../google.service.js');

    expect(await getGoogleStatus(ORG)).toEqual({
      connected: true,
      email: 'comercial@birthhub360.com.br',
      hasCalendarWriteScope: false,
    });
  });
});

describe('getUpcomingCalendarEvents', () => {
  it('lança GoogleNotConnectedError quando a organização nunca conectou', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue(null);
    const { getUpcomingCalendarEvents, GoogleNotConnectedError } = await import(
      '../google.service.js'
    );

    await expect(getUpcomingCalendarEvents(ORG)).rejects.toBeInstanceOf(GoogleNotConnectedError);
  });

  it('usa o access_token salvo quando ainda não expirou', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue({
      accessToken: 'at-valid',
      refreshToken: 'rt-1',
      expiresAt: new Date(Date.now() + 3600_000),
    } as never);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [
            {
              id: 'ev1',
              summary: 'Reunião',
              start: { dateTime: '2026-08-03T10:00:00Z' },
              hangoutLink: 'https://meet.google.com/abc-defg-hij',
              attendees: [
                { email: 'comercial@birthhub360.com.br', self: true },
                { email: 'cliente@empresa.com.br' },
              ],
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const { getUpcomingCalendarEvents } = await import('../google.service.js');

    const events = await getUpcomingCalendarEvents(ORG);

    expect(events).toEqual([
      {
        id: 'ev1',
        summary: 'Reunião',
        start: '2026-08-03T10:00:00Z',
        end: null,
        hangoutLink: 'https://meet.google.com/abc-defg-hij',
        attendees: ['cliente@empresa.com.br'],
      },
    ]);
    expect(fetchMock.mock.calls[0][1]).toEqual(
      expect.objectContaining({ headers: { Authorization: 'Bearer at-valid' } }),
    );
    expect(refreshAccessTokenMock).not.toHaveBeenCalled();
    fetchMock.mockRestore();
  });

  it('renova o access_token via refresh_token quando o salvo já expirou', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue({
      accessToken: 'at-expirado',
      refreshToken: 'rt-1',
      expiresAt: new Date(Date.now() - 1000),
    } as never);
    refreshAccessTokenMock.mockResolvedValue({
      credentials: { access_token: 'at-novo', expiry_date: Date.now() + 3600_000 },
    });
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));
    const { getUpcomingCalendarEvents } = await import('../google.service.js');

    await getUpcomingCalendarEvents(ORG);

    expect(setCredentialsMock).toHaveBeenCalledWith({ refresh_token: 'rt-1' });
    expect(prisma.googleWorkspaceConnection.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ accessToken: 'at-novo' }),
      }),
    );
    expect(fetchMock.mock.calls[0][1]).toEqual(
      expect.objectContaining({ headers: { Authorization: 'Bearer at-novo' } }),
    );
    fetchMock.mockRestore();
  });
});

describe('createCalendarEvent', () => {
  const connected = {
    accessToken: 'at-valid',
    refreshToken: 'rt-1',
    expiresAt: new Date(Date.now() + 3600_000),
  };

  it('cria o evento com Google Meet e devolve o hangoutLink já pronto na resposta do POST', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue(connected as never);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'evt-1',
          hangoutLink: 'https://meet.google.com/abc-defg-hij',
          iCalUID: 'ical-1@google.com',
        }),
        { status: 200 },
      ),
    );
    const { createCalendarEvent } = await import('../google.service.js');

    const result = await createCalendarEvent(ORG, {
      summary: 'Reunião comercial',
      start: new Date('2026-09-10T14:00:00Z'),
      end: new Date('2026-09-10T15:00:00Z'),
      attendees: ['lead@empresa.com'],
    });

    expect(result).toEqual({
      googleEventId: 'evt-1',
      meetUrl: 'https://meet.google.com/abc-defg-hij',
      iCalUID: 'ical-1@google.com',
    });
    const [url, options] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('conferenceDataVersion=1');
    expect(String(url)).toContain('sendUpdates=none');
    const body = JSON.parse((options as { body: string }).body);
    expect(body.conferenceData.createRequest.conferenceSolutionKey).toEqual({
      type: 'hangoutsMeet',
    });
    fetchMock.mockRestore();
  });

  it('espera o Meet ficar pronto (poll) quando o POST volta sem hangoutLink', async () => {
    vi.useFakeTimers();
    try {
      const { prisma } = await import('@/lib/prisma');
      vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue(connected as never);
      const fetchMock = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'evt-2' }), { status: 200 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ id: 'evt-2', hangoutLink: 'https://meet.google.com/xyz-wvut-srq' }),
            { status: 200 },
          ),
        );
      const { createCalendarEvent } = await import('../google.service.js');

      const promise = createCalendarEvent(ORG, {
        summary: 'Reunião comercial',
        start: new Date('2026-09-10T14:00:00Z'),
        end: new Date('2026-09-10T15:00:00Z'),
      });
      await vi.runAllTimersAsync();
      const result = await promise;

      expect(result.meetUrl).toBe('https://meet.google.com/xyz-wvut-srq');
      expect(fetchMock).toHaveBeenCalledTimes(2);
      fetchMock.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it('devolve meetUrl null (sem lançar) quando o Meet nunca fica pronto dentro do limite de tentativas', async () => {
    vi.useFakeTimers();
    try {
      const { prisma } = await import('@/lib/prisma');
      vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue(connected as never);
      const fetchMock = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(
          async () => new Response(JSON.stringify({ id: 'evt-3' }), { status: 200 }),
        );
      const { createCalendarEvent } = await import('../google.service.js');

      const promise = createCalendarEvent(ORG, {
        summary: 'Reunião comercial',
        start: new Date('2026-09-10T14:00:00Z'),
        end: new Date('2026-09-10T15:00:00Z'),
      });
      await vi.runAllTimersAsync();
      const result = await promise;

      expect(result).toEqual({ googleEventId: 'evt-3', meetUrl: null, iCalUID: null });
      fetchMock.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it('lança AppError quando o Google recusa a criação do evento', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue(connected as never);
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('erro', { status: 500 }));
    const { createCalendarEvent } = await import('../google.service.js');

    await expect(
      createCalendarEvent(ORG, {
        summary: 'Reunião comercial',
        start: new Date('2026-09-10T14:00:00Z'),
        end: new Date('2026-09-10T15:00:00Z'),
      }),
    ).rejects.toThrow(/Falha ao criar evento no Google Calendar/);
    fetchMock.mockRestore();
  });
});

describe('completeGoogleCallback', () => {
  async function validState() {
    const { getGoogleAuthUrl } = await import('../google.service.js');
    getGoogleAuthUrl(ORG);
    return generateAuthUrlMock.mock.calls.at(-1)![0].state;
  }

  it.each([
    [undefined, undefined],
    ['code', undefined],
    [undefined, 'state'],
    [['a'], 'state'],
  ])('rejeita (400) sem code/state válidos: code=%j state=%j', async (code, state) => {
    const { completeGoogleCallback } = await import('../google.service.js');

    await expect(completeGoogleCallback(ORG, code, state)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(getTokenMock).not.toHaveBeenCalled();
  });

  it('rejeita state adulterado ou de outra organização, sem trocar o código', async () => {
    const { completeGoogleCallback } = await import('../google.service.js');
    const state = await validState();

    await expect(completeGoogleCallback(ORG, 'c1', `${state}x`)).rejects.toThrow(/state inválido/);
    await expect(completeGoogleCallback('org-outro', 'c1', state)).rejects.toThrow(
      /state inválido/,
    );
    expect(getTokenMock).not.toHaveBeenCalled();
  });

  it('com code e state válidos troca o código por tokens', async () => {
    getTokenMock.mockResolvedValue({
      tokens: {
        access_token: 'at-1',
        refresh_token: 'rt-1',
        scope: 'a',
        expiry_date: Date.now() + 1000,
      },
    });
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ email: 'a@b.com' }), { status: 200 }));
    const { completeGoogleCallback } = await import('../google.service.js');

    const result = await completeGoogleCallback(ORG, 'c1', await validState());

    expect(result).toEqual({ email: 'a@b.com' });
    fetchMock.mockRestore();
  });
});

describe('updateCalendarEvent / deleteCalendarEvent (booking Fatia 3)', () => {
  const connected = {
    accessToken: 'at-valid',
    refreshToken: 'rt-1',
    expiresAt: new Date(Date.now() + 3600_000),
  };

  it('reagenda via PATCH sendUpdates=none mantendo id e Meet', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue(connected as never);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'evt-1',
          hangoutLink: 'https://meet.google.com/abc-defg-hij',
          iCalUID: 'ical-1@google.com',
        }),
        { status: 200 },
      ),
    );
    const { updateCalendarEvent } = await import('../google.service.js');

    const result = await updateCalendarEvent(ORG, 'evt-1', {
      start: new Date('2026-09-11T14:00:00Z'),
      end: new Date('2026-09-11T15:00:00Z'),
    });

    expect(result).toEqual({
      googleEventId: 'evt-1',
      meetUrl: 'https://meet.google.com/abc-defg-hij',
      iCalUID: 'ical-1@google.com',
    });
    const [url, options] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/events/evt-1?sendUpdates=none');
    expect((options as { method: string }).method).toBe('PATCH');
    fetchMock.mockRestore();
  });

  it('cancela via DELETE e trata 404/410 como já removido (idempotente)', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue(connected as never);
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response('gone', { status: 410 }));
    const { deleteCalendarEvent } = await import('../google.service.js');

    await expect(deleteCalendarEvent(ORG, 'evt-1')).resolves.toEqual({
      deleted: true,
      alreadyGone: false,
    });
    await expect(deleteCalendarEvent(ORG, 'evt-1')).resolves.toEqual({
      deleted: false,
      alreadyGone: true,
    });
    expect((fetchMock.mock.calls[0][1] as { method: string }).method).toBe('DELETE');
    fetchMock.mockRestore();
  });

  it('falha do Google no cancelamento lança, sem sucesso falso', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue(connected as never);
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('erro', { status: 500 }));
    const { deleteCalendarEvent } = await import('../google.service.js');

    await expect(deleteCalendarEvent(ORG, 'evt-1')).rejects.toThrow(/HTTP 500/);
    fetchMock.mockRestore();
  });
});

describe('getCalendarBusyIntervals (booking Fatia 6 prep)', () => {
  const connected = {
    accessToken: 'at-valid',
    refreshToken: 'rt-1',
    expiresAt: new Date(Date.now() + 3600_000),
  };

  it('lista ocupados ignorando cancelados e livres (transparent)', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue(connected as never);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [
            {
              status: 'confirmed',
              start: { dateTime: '2026-09-10T14:00:00Z' },
              end: { dateTime: '2026-09-10T15:00:00Z' },
            },
            {
              status: 'cancelled',
              start: { dateTime: '2026-09-10T16:00:00Z' },
              end: { dateTime: '2026-09-10T17:00:00Z' },
            },
            {
              status: 'confirmed',
              transparency: 'transparent',
              start: { dateTime: '2026-09-10T18:00:00Z' },
              end: { dateTime: '2026-09-10T19:00:00Z' },
            },
            { status: 'confirmed', start: { date: '2026-09-11' }, end: { date: '2026-09-12' } },
          ],
        }),
        { status: 200 },
      ),
    );
    const { getCalendarBusyIntervals } = await import('../google.service.js');

    const result = await getCalendarBusyIntervals(
      ORG,
      new Date('2026-09-10T00:00:00Z'),
      new Date('2026-09-12T00:00:00Z'),
    );

    expect(result).toEqual([
      { start: new Date('2026-09-10T14:00:00Z'), end: new Date('2026-09-10T15:00:00Z') },
      { start: new Date('2026-09-11T00:00:00Z'), end: new Date('2026-09-12T00:00:00Z') },
    ]);
    expect(String(fetchMock.mock.calls[0][0])).toContain('singleEvents=true');
    fetchMock.mockRestore();
  });

  it('falha do Google lança 502, sem lista vazia fingida', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue(connected as never);
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('erro', { status: 503 }));
    const { getCalendarBusyIntervals } = await import('../google.service.js');

    await expect(
      getCalendarBusyIntervals(ORG, new Date(), new Date(Date.now() + 3600_000)),
    ).rejects.toThrow(/HTTP 503/);
    fetchMock.mockRestore();
  });
});
