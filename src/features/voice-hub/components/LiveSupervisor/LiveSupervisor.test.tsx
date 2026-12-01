// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '../../store/useSessionStore.js';
import { LiveSupervisor } from './LiveSupervisor.js';

type Listener = (event: MessageEvent<string>) => void;

class MockEventSource {
  static lastInstance: MockEventSource | null = null;
  url: string;
  withCredentials: boolean;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  close = vi.fn();
  private listeners = new Map<string, Listener[]>();

  constructor(url: string, init?: { withCredentials?: boolean }) {
    this.url = url;
    this.withCredentials = Boolean(init?.withCredentials);
    MockEventSource.lastInstance = this;
  }

  addEventListener(event: string, cb: Listener) {
    const list = this.listeners.get(event) ?? [];
    list.push(cb);
    this.listeners.set(event, list);
  }

  removeEventListener(event: string, cb: Listener) {
    const list = this.listeners.get(event) ?? [];
    this.listeners.set(
      event,
      list.filter((fn) => fn !== cb),
    );
  }

  triggerOpen() {
    this.onopen?.();
  }

  triggerError() {
    this.onerror?.();
  }

  triggerEvent(event: string, data: unknown) {
    const msg = new MessageEvent<string>(event, { data: JSON.stringify(data) });
    for (const cb of this.listeners.get(event) ?? []) {
      cb(msg);
    }
  }
}

function getMockEventSource(): MockEventSource {
  const es = MockEventSource.lastInstance;
  if (!es)
    throw new Error('MockEventSource was not created — did the component call new EventSource()?');
  return es;
}

const SUPERVISOR_USER = {
  id: 'u1',
  email: 'supervisora@teste.com',
  role: 'admin',
  organizationId: 'tenant-1',
  permissions: ['supervision:intervene'],
};
const AGENT_USER = {
  id: 'u2',
  email: 'agente@teste.com',
  role: 'user',
  organizationId: 'tenant-1',
  permissions: [],
};
const DEDICATED_SUPERVISOR_USER = {
  id: 'u3',
  email: 'supervisor.dedicado@teste.com',
  role: 'supervisor',
  organizationId: 'tenant-1',
  permissions: ['supervision:intervene'],
};
const CUSTOM_ROLE_WITH_PERMISSION_USER = {
  id: 'u4',
  email: 'custom.permissao@teste.com',
  role: 'qa-lead',
  organizationId: 'tenant-1',
  permissions: ['supervision:intervene'],
};

const fetchMock = vi.fn();

describe('LiveSupervisor (SSE + REST ADR-011)', () => {
  beforeEach(() => {
    MockEventSource.lastInstance = null;
    vi.stubGlobal('EventSource', MockEventSource);
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchMock);
    useSessionStore.setState({ user: SUPERVISOR_USER, sessionStatus: 'authenticated' });
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    useSessionStore.setState({ user: null, sessionStatus: 'idle' });
  });

  it('renders a connecting state with no fabricated telemetry before the SSE stream connects', () => {
    render(<LiveSupervisor sessionId="sess-123" />);

    expect(screen.getByText('LIVE SUPERVISOR')).toBeInTheDocument();
    expect(screen.getByText('CONECTANDO...')).toBeInTheDocument();
    expect(screen.queryByText('85')).not.toBeInTheDocument();
    expect(screen.getByText(/Sem dados — aguardando conexão/)).toBeInTheDocument();
    expect(screen.getByText('Nenhuma objeção registrada nesta sessão.')).toBeInTheDocument();
  });

  it('subscribes to the session SSE stream and reflects live telemetry pushed over SSE', () => {
    render(<LiveSupervisor sessionId="sess-123" />);
    const es = getMockEventSource();

    expect(es.url).toBe('/api/voice/sessions/sess-123/telemetry');
    expect(es.withCredentials).toBe(true);

    act(() => {
      es.triggerOpen();
    });

    expect(screen.getByText('SSE CONECTADO')).toBeInTheDocument();
    expect(screen.getByText('Aguardando dados reais desta chamada...')).toBeInTheDocument();

    act(() => {
      es.triggerEvent('telemetry', {
        sessionId: 'sess-123',
        callDuration: 65,
        emotions: { empathy: 40, confidence: 30, frustration: 80 },
        intent: { primary: 'Reclamação sobre cobrança', confidence: 77 },
        objections: ['Preço muito alto'],
        alerts: [
          {
            id: 'a1',
            level: 'critical',
            message: 'Cliente irritado detectado',
            timestamp: Date.now(),
          },
        ],
      });
    });

    expect(screen.getByText('01:05')).toBeInTheDocument();
    expect(screen.getByText('Reclamação sobre cobrança')).toBeInTheDocument();
    expect(screen.getByText('Preço muito alto')).toBeInTheDocument();
    expect(screen.getByText('Cliente irritado detectado')).toBeInTheDocument();
  });

  it('ignores telemetry and intervention events stamped with a different sessionId (tenant/session isolation)', () => {
    render(<LiveSupervisor sessionId="sess-123" />);
    const es = getMockEventSource();

    act(() => {
      es.triggerOpen();
      es.triggerEvent('telemetry', {
        sessionId: 'sess-OTHER-TENANT',
        callDuration: 999,
        emotions: { empathy: 1, confidence: 1, frustration: 1 },
        intent: { primary: 'Vazamento cross-tenant', confidence: 1 },
        objections: [],
        alerts: [],
      });
      es.triggerEvent('intervention_triggered', {
        sessionId: 'sess-OTHER-TENANT',
        by: 'outro@tenant.com',
      });
    });

    expect(screen.queryByText('Vazamento cross-tenant')).not.toBeInTheDocument();
    expect(screen.getByText('Aguardando dados reais desta chamada...')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /intervir na chamada/i })).not.toBeDisabled();
  });

  it('shows a visible reconnecting state and marks stale data instead of freezing it as live', () => {
    render(<LiveSupervisor sessionId="sess-123" />);
    const es = getMockEventSource();

    act(() => {
      es.triggerOpen();
      es.triggerEvent('telemetry', {
        sessionId: 'sess-123',
        callDuration: 10,
        emotions: { empathy: 50, confidence: 50, frustration: 50 },
        intent: { primary: 'Qualificação', confidence: 80 },
        objections: [],
        alerts: [],
      });
    });

    expect(screen.getByText('Qualificação')).toBeInTheDocument();

    act(() => {
      es.triggerError();
    });

    expect(screen.getByText('RECONECTANDO...')).toBeInTheDocument();
    expect(screen.getByText(/Dados congelados/)).toBeInTheDocument();
    expect(screen.getByText('Qualificação')).toBeInTheDocument();
  });

  it('shows a disconnected state when the SSE stream never manages to connect', () => {
    render(<LiveSupervisor sessionId="sess-123" />);
    const es = getMockEventSource();

    act(() => {
      es.triggerError();
    });

    expect(screen.getByText('SSE OFFLINE')).toBeInTheDocument();
  });

  it('disables the control for a user lacking the supervision:intervene permission', () => {
    useSessionStore.setState({ user: AGENT_USER, sessionStatus: 'authenticated' });
    render(<LiveSupervisor sessionId="sess-123" />);

    const interveneButton = screen.getByRole('button', { name: /intervir na chamada/i });
    expect(interveneButton).toBeDisabled();
    expect(screen.getByText(/Apenas supervisores podem intervir/)).toBeInTheDocument();
  });

  it('also allows the dedicated supervisor role to intervene, not just admin', () => {
    useSessionStore.setState({ user: DEDICATED_SUPERVISOR_USER, sessionStatus: 'authenticated' });
    render(<LiveSupervisor sessionId="sess-123" />);

    const interveneButton = screen.getByRole('button', { name: /intervir na chamada/i });
    expect(interveneButton).not.toBeDisabled();
    expect(screen.queryByText(/Apenas supervisores podem intervir/)).not.toBeInTheDocument();
  });

  it('allows intervention based on user.permissions alone, regardless of role name', () => {
    useSessionStore.setState({
      user: CUSTOM_ROLE_WITH_PERMISSION_USER,
      sessionStatus: 'authenticated',
    });
    render(<LiveSupervisor sessionId="sess-123" />);

    const interveneButton = screen.getByRole('button', { name: /intervir na chamada/i });
    expect(interveneButton).not.toBeDisabled();
    expect(screen.queryByText(/Apenas supervisores podem intervir/)).not.toBeInTheDocument();
  });

  it('disables the control when permissions is present but missing supervision:intervene', () => {
    useSessionStore.setState({
      user: { ...AGENT_USER, role: 'admin', permissions: ['some:other-permission'] },
      sessionStatus: 'authenticated',
    });
    render(<LiveSupervisor sessionId="sess-123" />);

    const interveneButton = screen.getByRole('button', { name: /intervir na chamada/i });
    expect(interveneButton).toBeDisabled();
    expect(screen.getByText(/Apenas supervisores podem intervir/)).toBeInTheDocument();
  });

  it('posts an audited intervention via REST and disables further intervention once triggered', async () => {
    const user = userEvent.setup();
    render(<LiveSupervisor sessionId="sess-123" />);

    const interveneButton = screen.getByRole('button', { name: /intervir na chamada/i });
    expect(interveneButton).not.toBeDisabled();

    await user.click(interveneButton);

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/voice/sessions/sess-123/intervene',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
      }),
    );
    expect(screen.getByRole('button', { name: /intervenção enviada/i })).toBeDisabled();
    expect(screen.getByText(new RegExp(SUPERVISOR_USER.email))).toBeInTheDocument();
  });

  it('rolls back optimistic intervention state when server rejects with 403', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403 });
    const user = userEvent.setup();
    render(<LiveSupervisor sessionId="sess-123" />);

    const interveneButton = screen.getByRole('button', { name: /intervir na chamada/i });
    await user.click(interveneButton);

    expect(screen.getByRole('button', { name: /intervir na chamada/i })).not.toBeDisabled();
  });

  it('reflects a concurrent intervention from another supervisor without a silent race', () => {
    render(<LiveSupervisor sessionId="sess-123" />);
    const es = getMockEventSource();

    act(() => {
      es.triggerEvent('intervention_triggered', {
        sessionId: 'sess-123',
        by: 'outro.supervisor@teste.com',
        at: Date.now(),
      });
    });

    expect(
      screen.getByRole('button', { name: /intervenção ativa \(outro supervisor\)/i }),
    ).toBeDisabled();
    expect(screen.getByText(/outro\.supervisor@teste\.com/)).toBeInTheDocument();
  });

  it('announces a new critical alert through a dedicated aria-live region', () => {
    render(<LiveSupervisor sessionId="sess-123" />);
    const es = getMockEventSource();

    act(() => {
      es.triggerOpen();
      es.triggerEvent('telemetry', {
        sessionId: 'sess-123',
        callDuration: 5,
        emotions: { empathy: 50, confidence: 50, frustration: 90 },
        intent: { primary: 'Cancelamento', confidence: 60 },
        objections: [],
        alerts: [
          {
            id: 'crit-1',
            level: 'critical',
            message: 'Cliente ameaça cancelar contrato',
            timestamp: Date.now(),
          },
        ],
      });
    });

    const liveRegion = screen.getByRole('alert');
    expect(liveRegion).toHaveAttribute('aria-live', 'assertive');
    expect(liveRegion).toHaveTextContent('Cliente ameaça cancelar contrato');
  });

  it('announces new warning/info alerts through a separate polite region, without duplicating the critical one', () => {
    render(<LiveSupervisor sessionId="sess-123" />);
    const es = getMockEventSource();

    act(() => {
      es.triggerOpen();
      es.triggerEvent('telemetry', {
        sessionId: 'sess-123',
        callDuration: 5,
        emotions: { empathy: 50, confidence: 50, frustration: 60 },
        intent: { primary: 'Suporte', confidence: 60 },
        objections: [],
        alerts: [
          { id: 'warn-1', level: 'warning', message: 'Tom de voz elevado', timestamp: Date.now() },
          {
            id: 'info-1',
            level: 'info',
            message: 'Cliente mencionou concorrente',
            timestamp: Date.now(),
          },
        ],
      });
    });

    const politeRegion = screen.getByRole('status');
    expect(politeRegion).toHaveAttribute('aria-live', 'polite');
    expect(politeRegion).toHaveTextContent('Cliente mencionou concorrente');

    const criticalRegion = screen.getByRole('alert');
    expect(criticalRegion).toHaveTextContent('');

    act(() => {
      es.triggerEvent('telemetry', {
        sessionId: 'sess-123',
        callDuration: 6,
        emotions: { empathy: 50, confidence: 50, frustration: 60 },
        intent: { primary: 'Suporte', confidence: 60 },
        objections: [],
        alerts: [
          { id: 'warn-1', level: 'warning', message: 'Tom de voz elevado', timestamp: Date.now() },
          {
            id: 'info-1',
            level: 'info',
            message: 'Cliente mencionou concorrente',
            timestamp: Date.now(),
          },
          {
            id: 'crit-2',
            level: 'critical',
            message: 'Cliente exige cancelamento imediato',
            timestamp: Date.now(),
          },
        ],
      });
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Cliente exige cancelamento imediato');
    expect(screen.getByRole('status')).toHaveTextContent('Cliente mencionou concorrente');
  });
});
