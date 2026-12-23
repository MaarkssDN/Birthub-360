export type IceConnectionState =
  | 'new'
  | 'checking'
  | 'connected'
  | 'completed'
  | 'disconnected'
  | 'failed'
  | 'closed';

export interface SipPeerSessionPort {
  callId: string;
  restartIce(): void;
  sendReInviteWithIceRestart(callId: string): Promise<{ sdpAccepted: boolean }>;
}

export interface IceRestartResult {
  callId: string;
  restarted: boolean;
  attempt: number;
  networkType: string;
}

const DEFAULT_REINVITE_TIMEOUT_MS = 10_000;

function positiveFinite(value: number | undefined, fallback: number, name: string): number {
  const resolved = value ?? fallback;
  if (!Number.isFinite(resolved) || resolved <= 0) {
    throw new Error(`${name} deve ser um número positivo e finito.`);
  }
  return resolved;
}

export class SipVoipDialer {
  private restartAttemptsByCall = new Map<string, number>();
  private restartInFlightByCall = new Set<string>();
  private readonly maxIceRestartAttempts: number;
  private readonly reInviteTimeoutMs: number;

  constructor(options?: { maxIceRestartAttempts?: number; reInviteTimeoutMs?: number }) {
    this.maxIceRestartAttempts = positiveFinite(
      options?.maxIceRestartAttempts,
      3,
      'maxIceRestartAttempts',
    );
    this.reInviteTimeoutMs = positiveFinite(
      options?.reInviteTimeoutMs,
      DEFAULT_REINVITE_TIMEOUT_MS,
      'reInviteTimeoutMs',
    );
  }

  async handleNetworkOrIceTransition(params: {
    session: SipPeerSessionPort;
    iceState: IceConnectionState;
    networkType?: 'wifi' | 'cellular' | 'ethernet' | 'unknown';
    forceNetworkSwitch?: boolean;
  }): Promise<IceRestartResult> {
    const { session, iceState, networkType = 'unknown', forceNetworkSwitch = false } = params;

    if (iceState === 'closed') {
      this.restartAttemptsByCall.delete(session.callId);
      this.restartInFlightByCall.delete(session.callId);
      return { callId: session.callId, restarted: false, attempt: 0, networkType };
    }

    const shouldRestart =
      forceNetworkSwitch || iceState === 'disconnected' || iceState === 'failed';

    if (!shouldRestart) {
      if (iceState === 'connected' || iceState === 'completed') {
        this.restartAttemptsByCall.set(session.callId, 0);
      }
      return {
        callId: session.callId,
        restarted: false,
        attempt: this.restartAttemptsByCall.get(session.callId) ?? 0,
        networkType,
      };
    }

    // Transições concorrentes da mesma chamada não disparam re-INVITEs
    // paralelos nem consomem tentativas em duplicidade.
    if (this.restartInFlightByCall.has(session.callId)) {
      return {
        callId: session.callId,
        restarted: false,
        attempt: this.restartAttemptsByCall.get(session.callId) ?? 0,
        networkType,
      };
    }

    const currentAttempt = (this.restartAttemptsByCall.get(session.callId) ?? 0) + 1;
    if (currentAttempt > this.maxIceRestartAttempts) {
      throw new Error(
        `Limite máximo de tentativas de ICE restart (${this.maxIceRestartAttempts}) excedido para a chamada "${session.callId}".`,
      );
    }
    this.restartAttemptsByCall.set(session.callId, currentAttempt);
    this.restartInFlightByCall.add(session.callId);

    session.restartIce();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const { sdpAccepted } = await Promise.race([
        session.sendReInviteWithIceRestart(session.callId),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('re-invite-timeout')), this.reInviteTimeoutMs);
        }),
      ]);
      return { callId: session.callId, restarted: sdpAccepted, attempt: currentAttempt, networkType };
    } catch {
      // Timeout ou erro de sinalização: estado verdadeiro é "não reiniciou",
      // sem pendurar a chamada nem declarar sucesso.
      return { callId: session.callId, restarted: false, attempt: currentAttempt, networkType };
    } finally {
      if (timer) clearTimeout(timer);
      this.restartInFlightByCall.delete(session.callId);
    }
  }
}
