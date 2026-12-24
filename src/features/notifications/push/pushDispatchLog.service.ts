import { prisma } from '../../../lib/prisma.js';
import type { PushDispatchPlan } from './pushDispatch.js';

/**
 * Log idempotente do plano de despacho (reposição 16/12, Agente 84 — Pia).
 *
 * Defeito corrigido: dedupKey existia só no plano em memória — o mesmo alerta
 * disparado duas vezes gerava dois planos idênticos e, com sender, viraria
 * push duplicado. Agora o plano é registrado com dedupKey única; repetição
 * retorna `duplicate: true` sem criar novo registro. Sem título/corpo/PII.
 */

interface PushDispatchLogDelegate {
  create(args: unknown): Promise<Record<string, unknown>>;
  findUnique(args: unknown): Promise<Record<string, unknown> | null>;
}

function delegate(): PushDispatchLogDelegate {
  const found = (prisma as unknown as { pushDispatchLog?: PushDispatchLogDelegate })
    .pushDispatchLog;
  if (!found) {
    throw new Error(
      'PushDispatchLog indisponível: client Prisma sem o model (regenerar na integração).',
    );
  }
  return found;
}

export interface RecordedDispatchPlan {
  id: string;
  duplicate: boolean;
}

export async function recordDispatchPlan(input: {
  organizationId: string;
  userId: string;
  notificationId: string | null;
  plan: PushDispatchPlan;
}): Promise<RecordedDispatchPlan> {
  const { plan } = input;
  try {
    const created = await delegate().create({
      data: {
        organizationId: input.organizationId,
        userId: input.userId,
        notificationId: input.notificationId,
        dedupKey: plan.dedupKey,
        state: plan.state,
        deviceCount: plan.deviceCount,
        deferredDeviceCount: plan.deferredDeviceCount,
        deepLink: plan.payload.data.deepLink,
      },
    });
    return { id: String(created.id), duplicate: false };
  } catch (err) {
    if ((err as { code?: string })?.code !== 'P2002') throw err;
    const existing = await delegate().findUnique({ where: { dedupKey: plan.dedupKey } });
    // Conflito de outro tenant não revela o registro: id vazio + duplicate.
    if (
      !existing ||
      existing.organizationId !== input.organizationId ||
      existing.userId !== input.userId
    ) {
      return { id: '', duplicate: true };
    }
    return { id: String(existing.id), duplicate: true };
  }
}
