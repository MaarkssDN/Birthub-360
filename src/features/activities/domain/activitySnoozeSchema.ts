import { z } from 'zod';
import { cleanActivityMachineText } from '../../../lib/zod.js';

/**
 * Schema do POST /activities/:id/snooze.
 *
 * Era a única escrita de atividades sem `validateRequest`: o controller fazia
 * `duration || 'tomorrow'`, então body ausente/vazio adiava para amanhã às
 * 09:00 e respondia sucesso — default silencioso que o use case já rejeita
 * para duração desconhecida ("erro do cliente", ActivityUseCases.snoozeActivity).
 * Aqui `duration` é obrigatória e fechada no enum; sem ela é 400, sem adiar nada.
 */
export const ACTIVITY_SNOOZE_DURATIONS = ['2h', 'tomorrow', 'next_week'] as const;

export type ActivitySnoozeDuration = (typeof ACTIVITY_SNOOZE_DURATIONS)[number];

export const activitySnoozeSchema = z.object({
  // Duração copiada em largura total/com invisível normaliza antes do
  // enum (FIX-AGENDA-35); só-invisível vira vazio e rejeita.
  duration: z
    .string()
    .transform(cleanActivityMachineText)
    .pipe(
      z.enum(ACTIVITY_SNOOZE_DURATIONS, {
        message: 'Duração de snooze inválida. Use 2h, tomorrow ou next_week.',
      }),
    ),
});
