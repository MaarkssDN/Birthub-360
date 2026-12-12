import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma.js';

/**
 * DEM-20261211-011 — escritas diretas do enxame passam por aprovação humana.
 *
 * Mesmo mecanismo de `agents/opsPendingActions.tool.ts` (GOV-13): a ferramenta de IA não grava o
 * efeito; só registra uma `AIPendingAction`, e a execução real acontece no executor central
 * (`services/aiPendingAction.service.ts`) quando um humano aprova em `POST /agent/pending/:id/approve`.
 */

/** Janela de deduplicação (igual à do OpsAgent): a retentativa do loop de tool-calling para a
 * MESMA proposta dentro da janela colapsa numa única linha da fila de aprovação. */
const IDEMPOTENCY_BUCKET_MS = 30 * 60 * 1000;

export interface PendingWriteProposal {
  organizationId: string;
  entity: string;
  action: string;
  payload: Prisma.InputJsonObject;
  riskLevel: 'low' | 'medium' | 'high';
  agentRole?: string;
}

export type PendingWriteResult =
  | { ok: true; pendingActionId: string; duplicate: boolean }
  | { ok: false; error: string };

function isUniqueConstraintViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002'
  );
}

export function proposalIdempotencyKey(
  action: string,
  payload: Prisma.InputJsonObject,
  now: number = Date.now(),
): string {
  const digest = createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 32);
  return `swarm:${action}:${digest}:${Math.floor(now / IDEMPOTENCY_BUCKET_MS)}`;
}

export async function proposePendingWrite(
  proposal: PendingWriteProposal,
): Promise<PendingWriteResult> {
  const idempotencyKey = proposalIdempotencyKey(proposal.action, proposal.payload);
  try {
    const created = await prisma.aIPendingAction.create({
      data: {
        entity: proposal.entity,
        action: proposal.action,
        agentRole: proposal.agentRole ?? null,
        riskLevel: proposal.riskLevel,
        idempotencyKey,
        organizationId: proposal.organizationId,
        payload: proposal.payload,
      },
      select: { id: true },
    });
    return { ok: true, pendingActionId: created.id, duplicate: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!isUniqueConstraintViolation(error)) {
      return { ok: false, error: message };
    }
    const existing = await prisma.aIPendingAction.findUnique({
      where: {
        organizationId_idempotencyKey: {
          organizationId: proposal.organizationId,
          idempotencyKey,
        },
      },
      select: { id: true },
    });
    return existing
      ? { ok: true, pendingActionId: existing.id, duplicate: true }
      : { ok: false, error: message };
  }
}
