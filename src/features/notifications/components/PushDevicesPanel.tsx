import { BellOff, Loader2, Smartphone } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Card } from '../../../components/ui/Card.js';
import { toast } from '../../../lib/toast.js';
import { type PushDeviceSummary, pushDevicesApi } from '../pushDevices.api.js';

/**
 * Painel de dispositivos de push do próprio usuário (LOTE 41, Agente 84 — Pia).
 *
 * Defeito corrigido: o registro/preferências de push existiam só como API —
 * pushDevicesApi era código morto e o usuário não tinha como ver aparelhos,
 * desligar o push (opt-out), controlar lock screen ou horário de silêncio.
 *
 * OP-005 (23/12/2026): o botão abaixo pede a permissão runtime e registra o
 * aparelho de verdade (pushRegistration.ts). Verdade de estado: sem
 * google-services.json/credencial do sender no ambiente, o registro falha e
 * o painel diz isso — nunca afirma que push será entregue.
 */

const DEFAULT_QUIET = { startHour: 22, endHour: 7 };

export function describePushDevice(device: PushDeviceSummary): string {
  const platform =
    device.platform === 'android' ? 'Android' : device.platform === 'ios' ? 'iOS' : 'Web';
  const parts = [platform];
  if (device.appVersion) parts.push(`v${device.appVersion}`);
  parts.push(device.enabled ? 'push ligado' : 'push desligado');
  if (device.quietHours) {
    parts.push(`silêncio ${device.quietHours.startHour}h–${device.quietHours.endHour}h`);
  }
  return parts.join(' · ');
}

function Toggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex items-center gap-2 text-xs font-semibold text-ink-2 hover:text-ink disabled:opacity-50"
    >
      <span
        className={`inline-flex h-5 w-9 items-center rounded-full px-0.5 transition-colors ${
          checked ? 'bg-success justify-end' : 'bg-surface-2 justify-start'
        }`}
      >
        <span className="h-4 w-4 rounded-full bg-white shadow" />
      </span>
      {label}
    </button>
  );
}

export function PushDevicesPanel() {
  const [devices, setDevices] = useState<PushDeviceSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [activating, setActivating] = useState(false);

  const load = useCallback(async () => {
    try {
      const { items } = await pushDevicesApi.listOwn();
      setDevices(items);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const update = useCallback(
    async (
      device: PushDeviceSummary,
      prefs: Parameters<typeof pushDevicesApi.updatePreferences>[1],
    ) => {
      setBusyId(device.id);
      try {
        await pushDevicesApi.updatePreferences(device.id, prefs);
        await load();
      } catch (err) {
        toast.error((err as Error).message);
      } finally {
        setBusyId(null);
      }
    },
    [load],
  );

  const activate = useCallback(async () => {
    setActivating(true);
    try {
      const { initNativePushRegistration } = await import('../pushRegistration.js');
      const result = await initNativePushRegistration();
      if (result.status === 'registered') {
        toast.success('Aparelho registrado para push.');
        await load();
      } else if (result.status === 'permission_denied') {
        toast.error('Permissão de notificações negada neste aparelho.');
      } else if (result.status === 'unsupported') {
        toast.error('Push nativo só está disponível no aplicativo Android/iOS.');
      } else {
        toast.error('Não foi possível registrar este aparelho para push.');
      }
    } catch {
      toast.error('Não foi possível registrar este aparelho para push.');
    } finally {
      setActivating(false);
    }
  }, [load]);

  return (
    <Card padding="lg">
      <div className="flex items-center gap-2 mb-1">
        <Smartphone className="w-4 h-4 text-ink-2" />
        <h3 className="text-sm font-semibold text-ink">Dispositivos de push</h3>
      </div>
      <p className="text-xs text-ink-2 mb-4">
        Ative o push neste aparelho para registrá-lo. A entrega depende da configuração do provedor
        (FCM/APNS) no ambiente; as preferências abaixo valem por aparelho.
      </p>
      <button
        type="button"
        disabled={activating}
        onClick={() => void activate()}
        className="mb-4 inline-flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-xs font-semibold text-ink hover:bg-surface disabled:opacity-50"
      >
        {activating && <Loader2 className="w-4 h-4 animate-spin" />}
        Ativar push neste aparelho
      </button>

      {devices === null && !error && (
        <p className="text-sm text-ink-2 flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Carregando dispositivos…
        </p>
      )}
      {error && <p className="text-sm text-danger-active dark:text-danger">{error}</p>}
      {devices !== null && devices.length === 0 && (
        <p className="text-sm text-ink-2 flex items-center gap-2">
          <BellOff className="w-4 h-4" /> Nenhum aparelho registrado para esta conta.
        </p>
      )}

      <div className="space-y-3">
        {(devices ?? []).map((device) => (
          <div
            key={device.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3"
          >
            <div>
              <p className="text-sm font-semibold text-ink">{describePushDevice(device)}</p>
              <p className="text-xs text-ink-2">
                Último uso: {new Date(device.lastSeenAt).toLocaleString('pt-BR')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <Toggle
                label="Push"
                checked={device.enabled}
                disabled={busyId === device.id}
                onChange={(enabled) => void update(device, { enabled })}
              />
              <Toggle
                label="Conteúdo na tela bloqueada"
                checked={device.showBodyOnLockScreen}
                disabled={busyId === device.id}
                onChange={(showBodyOnLockScreen) => void update(device, { showBodyOnLockScreen })}
              />
              <Toggle
                label="Só alertas"
                checked={device.disabledKinds.includes('Info')}
                disabled={busyId === device.id}
                onChange={(onlyAlerts) =>
                  void update(device, {
                    disabledKinds: onlyAlerts ? ['Info', 'Success', 'Warning'] : [],
                  })
                }
              />
              <Toggle
                label={`Silêncio ${DEFAULT_QUIET.startHour}h–${DEFAULT_QUIET.endHour}h`}
                checked={device.quietHours !== null}
                disabled={busyId === device.id}
                onChange={(on) =>
                  void update(device, {
                    quietHours: on
                      ? {
                          ...DEFAULT_QUIET,
                          utcOffsetMinutes: -new Date().getTimezoneOffset(),
                        }
                      : null,
                  })
                }
              />
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
