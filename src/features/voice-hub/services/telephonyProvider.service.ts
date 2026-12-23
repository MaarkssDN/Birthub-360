/**
 * Conector de Telefonia Primário com Eventos de Tarifação (Passo 57 / Agente 12)
 * Integração com 3CX / Twilio e emissão de eventos de bilhetagem.
 */

import { logger } from '../../../lib/logger.js';

export interface TelephonyBillingEvent {
  callId: string;
  organizationId: string;
  durationSeconds: number;
  costInCents: number;
  provider: '3cx' | 'twilio';
}

export class TelephonyProviderService {
  public async initiateCall(
    organizationId: string,
    to: string,
    from: string,
  ): Promise<{ callId: string; status: string }> {
    if (!organizationId || !to || !from) {
      throw new Error('organizationId, destino e origem são obrigatórios para iniciar chamada.');
    }
    // Nenhum provedor (3CX/Twilio) está integrado neste serviço: falhar de
    // forma observável em vez de fabricar callId e status IN_PROGRESS.
    logger.warn(
      { organizationId },
      'Chamada não iniciada: provedor de telefonia não integrado neste serviço',
    );
    throw new Error('Provedor de telefonia não integrado: chamada não iniciada.');
  }

  public calculateBilling(
    durationSeconds: number,
    provider: '3cx' | 'twilio',
    context: { organizationId: string; callId: string },
  ): TelephonyBillingEvent {
    if (!context?.organizationId || !context?.callId) {
      throw new Error('organizationId e callId reais são obrigatórios para tarifar.');
    }
    if (!Number.isFinite(durationSeconds) || durationSeconds < 0) {
      throw new Error('durationSeconds deve ser finito e não negativo.');
    }
    // 3CX SIP Trunking: ~5 centavos/min; Twilio: ~15 centavos/min
    const ratePerMinute = provider === '3cx' ? 5 : 15;
    const minutes = Math.ceil(durationSeconds / 60);
    const costInCents = minutes * ratePerMinute;

    return {
      callId: context.callId,
      organizationId: context.organizationId,
      durationSeconds,
      costInCents,
      provider,
    };
  }
}

export const telephonyProvider = new TelephonyProviderService();
