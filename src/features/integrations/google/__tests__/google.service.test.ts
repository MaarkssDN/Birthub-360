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

    expect(() => getGoogleAuthUrl(ORG, 'user-1')).toThrow(GoogleNotConfiguredError);
  });

  it('lança GoogleNotConfiguredError sem PUBLIC_BASE_URL', async () => {
    mockedEnv = { GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', BETTER_AUTH_SECRET: 'x' };
    const { getGoogleAuthUrl, GoogleNotConfiguredError } = await import('../google.service.js');

    expect(() => getGoogleAuthUrl(ORG, 'user-1')).toThrow(GoogleNotConfiguredError);
  });

  it('gera a URL real com escopos de Gmail/Calendar e access_type offline', async () => {
    const { getGoogleAuthUrl } = await import('../google.service.js');

    const url = getGoogleAuthUrl(ORG, 'user-1');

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
    getGoogleAuthUrl(ORG, 'user-1');
    const [[{ state }]] = generateAuthUrlMock.mock.calls.map((call) => call);

    expect(verifyState(state, ORG, 'user-1')).toBe(true);
    expect(verifyState(state, 'org-outro', 'user-1')).toBe(false);
  });

  it('rejeita um state adulterado', async () => {
    const { getGoogleAuthUrl, verifyState } = await import('../google.service.js');
    getGoogleAuthUrl(ORG, 'user-1');
    const [[{ state }]] = generateAuthUrlMock.mock.calls.map((call) => call);

    expect(verifyState(`${state}x`, ORG, 'user-1')).toBe(false);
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
        allDay: false,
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
      meetStatus: 'ready',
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

      expect(result).toEqual({ googleEventId: 'evt-3', meetUrl: null, meetStatus: 'pending', iCalUID: null });
      fetchMock.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it('idempotencyKey gera ID determinístico tenant-scoped e envia timeZone (FIX-CALENDARIO-REUNIOES-2)', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue(connected as never);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify({ id: 'x', hangoutLink: 'https://meet.google.com/abc-defg-hij' }),
          { status: 200 },
        ),
    );
    const { createCalendarEvent } = await import('../google.service.js');
    const input = {
      summary: 'Demo',
      start: new Date('2027-01-10T14:00:00Z'),
      end: new Date('2027-01-10T15:00:00Z'),
      idempotencyKey: 'booking:act-1',
    };
    await createCalendarEvent(ORG, input);
    await createCalendarEvent(ORG, input);
    await createCalendarEvent('outra-org', input);
    const bodies = fetchMock.mock.calls.map((c) => JSON.parse((c[1] as { body: string }).body));
    expect(bodies[0].id).toBe(bodies[1].id);
    expect(bodies[0].id).not.toBe(bodies[2].id);
    expect(bodies[0].start).toEqual({
      dateTime: '2027-01-10T14:00:00.000Z',
      timeZone: 'America/Sao_Paulo',
    });
    fetchMock.mockRestore();
  });

  it('409 com idempotencyKey devolve o evento existente (replay, sem duplicar)', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue(connected as never);
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('conflito', { status: 409 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'evt-existente',
            hangoutLink: 'https://meet.google.com/abc-defg-hij',
            iCalUID: 'uid-9',
          }),
          { status: 200 },
        ),
      );
    const { createCalendarEvent } = await import('../google.service.js');
    const result = await createCalendarEvent(ORG, {
      summary: 'Demo',
      start: new Date('2027-01-10T14:00:00Z'),
      end: new Date('2027-01-10T15:00:00Z'),
      idempotencyKey: 'booking:act-1',
    });
    expect(result.googleEventId).toBe('evt-existente');
    fetchMock.mockRestore();
  });

  it('rejeita intervalo/e-mail/fuso inválidos sem chamar o Google', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const { createCalendarEvent } = await import('../google.service.js');
    const base = {
      summary: 'Demo',
      start: new Date('2027-01-10T14:00:00Z'),
      end: new Date('2027-01-10T15:00:00Z'),
    };
    await expect(
      createCalendarEvent(ORG, { ...base, end: base.start }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      createCalendarEvent(ORG, { ...base, attendees: ['invalido'] }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      createCalendarEvent(ORG, { ...base, timeZone: 'Marte/Olympus' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockRestore();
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

describe('state vinculado ao usuário com expiração (FIX-CALENDARIO-REUNIOES-3)', () => {
  it('rejeita state de outro usuário e state expirado', async () => {
    const { getGoogleAuthUrl, verifyState } = await import('../google.service.js');
    getGoogleAuthUrl(ORG, 'user-1');
    const state = generateAuthUrlMock.mock.calls.at(-1)![0].state;
    expect(verifyState(state, ORG, 'user-2')).toBe(false);
    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.now() + 11 * 60_000);
      expect(verifyState(state, ORG, 'user-1')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('completeGoogleCallback', () => {
  async function validState() {
    const { getGoogleAuthUrl } = await import('../google.service.js');
    getGoogleAuthUrl(ORG, 'user-1');
    return generateAuthUrlMock.mock.calls.at(-1)![0].state;
  }

  it.each([
    [undefined, undefined],
    ['code', undefined],
    [undefined, 'state'],
    [['a'], 'state'],
  ])('rejeita (400) sem code/state válidos: code=%j state=%j', async (code, state) => {
    const { completeGoogleCallback } = await import('../google.service.js');

    await expect(completeGoogleCallback(ORG, 'user-1', code, state)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(getTokenMock).not.toHaveBeenCalled();
  });

  it('rejeita state adulterado ou de outra organização, sem trocar o código', async () => {
    const { completeGoogleCallback } = await import('../google.service.js');
    const state = await validState();

    await expect(completeGoogleCallback(ORG, 'user-1', 'c1', `${state}x`)).rejects.toThrow(/state inválido/);
    await expect(completeGoogleCallback('org-outro', 'user-1', 'c1', state)).rejects.toThrow(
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

    const result = await completeGoogleCallback(ORG, 'user-1', 'c1', await validState());

    expect(result).toEqual({ email: 'a@b.com' });
    fetchMock.mockRestore();
  });
});

describe('disconnectGoogle — revogação (FIX-CALENDARIO-REUNIOES-3)', () => {
  it('revoga o refresh_token no Google antes de apagar a conexão local', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue({
      refreshToken: 'rt-revogar',
    } as never);
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 200 }));
    const { disconnectGoogle } = await import('../google.service.js');
    await disconnectGoogle(ORG);
    expect(String(fetchMock.mock.calls[0][0])).toContain('oauth2.googleapis.com/revoke');
    expect(prisma.googleWorkspaceConnection.deleteMany).toHaveBeenCalledWith({
      where: { organizationId: ORG },
    });
    fetchMock.mockRestore();
  });
});

describe('cancel/reschedule + campos do evento (FIX-CALENDARIO-REUNIOES-4)', () => {
  const connected = {
    accessToken: 'at-valid',
    refreshToken: 'rt-1',
    expiresAt: new Date(Date.now() + 3600_000),
  };

  it('cancelar é idempotente: 404/410 contam como já cancelado', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue(connected as never);
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 410 }));
    const { cancelCalendarEvent } = await import('../google.service.js');
    await expect(cancelCalendarEvent(ORG, 'evt-1')).resolves.toEqual({
      cancelled: true,
      alreadyGone: true,
    });
    expect((fetchMock.mock.calls[0][1] as { method: string }).method).toBe('DELETE');
    fetchMock.mockRestore();
  });

  it('reagendar faz PATCH com timeZone e rejeita intervalo inválido sem chamar o Google', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue(connected as never);
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ id: 'evt-1' }), { status: 200 }));
    const { rescheduleCalendarEvent } = await import('../google.service.js');
    await rescheduleCalendarEvent(ORG, 'evt-1', {
      start: new Date('2027-02-01T14:00:00Z'),
      end: new Date('2027-02-01T15:00:00Z'),
    });
    const body = JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body);
    expect(body.start.timeZone).toBe('America/Sao_Paulo');
    await expect(
      rescheduleCalendarEvent(ORG, 'evt-1', {
        start: new Date('2027-02-01T15:00:00Z'),
        end: new Date('2027-02-01T14:00:00Z'),
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    fetchMock.mockRestore();
  });

  it('criação envia descrição/local/lembretes/recorrência e rejeita RRULE inválida', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue(connected as never);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ id: 'evt-9', hangoutLink: 'https://meet.google.com/abc-defg-hij' }),
        { status: 200 },
      ),
    );
    const { createCalendarEvent } = await import('../google.service.js');
    const base = {
      summary: 'Demo semanal',
      start: new Date('2027-02-01T14:00:00Z'),
      end: new Date('2027-02-01T15:00:00Z'),
    };
    await createCalendarEvent(ORG, {
      ...base,
      description: 'Pauta',
      location: 'Meet',
      reminderMinutes: [15],
      recurrenceRule: 'RRULE:FREQ=WEEKLY;COUNT=4',
    });
    const body = JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body);
    expect(body.description).toBe('Pauta');
    expect(body.reminders.overrides).toEqual([{ method: 'popup', minutes: 15 }]);
    expect(body.recurrence).toEqual(['RRULE:FREQ=WEEKLY;COUNT=4']);
    await expect(
      createCalendarEvent(ORG, { ...base, recurrenceRule: 'FREQ=WEEKLY\nX-INJECT:1' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    fetchMock.mockRestore();
  });
});

describe('checkCalendarFreeBusy (FIX-CALENDARIO-REUNIOES-5)', () => {
  it('devolve busy/hasConflict da agenda primary e rejeita janela > 31 dias', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue({
      accessToken: 'at-valid',
      refreshToken: 'rt-1',
      expiresAt: new Date(Date.now() + 3600_000),
    } as never);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          calendars: {
            primary: { busy: [{ start: '2027-03-01T14:00:00Z', end: '2027-03-01T15:00:00Z' }] },
          },
        }),
        { status: 200 },
      ),
    );
    const { checkCalendarFreeBusy } = await import('../google.service.js');
    const result = await checkCalendarFreeBusy(ORG, {
      start: new Date('2027-03-01T14:00:00Z'),
      end: new Date('2027-03-01T15:00:00Z'),
    });
    expect(result.hasConflict).toBe(true);
    expect(result.busy).toHaveLength(1);
    await expect(
      checkCalendarFreeBusy(ORG, {
        start: new Date('2027-03-01T14:00:00Z'),
        end: new Date('2027-05-01T14:00:00Z'),
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    fetchMock.mockRestore();
  });
});

describe('getCalendarEvent (FIX-CALENDARIO-REUNIOES-8)', () => {
  it('reconsulta evento e devolve meetStatus ready; 404 vira AppError 404', async () => {
    const { prisma } = await import('@/lib/prisma');
    vi.mocked(prisma.googleWorkspaceConnection.findUnique).mockResolvedValue({
      accessToken: 'at-valid',
      refreshToken: 'rt-1',
      expiresAt: new Date(Date.now() + 3600_000),
    } as never);
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'evt-1',
            summary: 'Demo',
            status: 'confirmed',
            start: { dateTime: '2027-03-01T14:00:00Z' },
            end: { dateTime: '2027-03-01T15:00:00Z' },
            hangoutLink: 'https://meet.google.com/abc-defg-hij',
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    const { getCalendarEvent } = await import('../google.service.js');
    const event = await getCalendarEvent(ORG, 'evt-1');
    expect(event.meetStatus).toBe('ready');
    expect(event.meetUrl).toContain('meet.google.com');
    await expect(getCalendarEvent(ORG, 'sumiu')).rejects.toMatchObject({ statusCode: 404 });
    fetchMock.mockRestore();
  });
});
