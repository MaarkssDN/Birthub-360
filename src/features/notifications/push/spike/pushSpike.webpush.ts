/**
 * Adapter de envio real do spike via `web-push@4.0.0` (MPL-2.0, §15 aprovado
 * só neste clone, sem merge do package sem G4). Não é exercitado nos testes
 * unitários (sender fake); envio real exige dispositivo + consentimento real.
 */
import { sendNotification, setVapidDetails } from 'web-push';
import type { PushSender, VapidConfig } from './pushSpike.js';

export function createWebPushSender(config: VapidConfig): PushSender {
  setVapidDetails(config.subject, config.publicKey, config.privateKey);
  return async (subscription, payload) => {
    await sendNotification(subscription, JSON.stringify(payload), {
      TTL: 3600,
      urgency: payload.kind === 'Alerta' ? 'high' : 'normal',
    });
  };
}
