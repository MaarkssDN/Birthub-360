/**
 * C27 (Nera 96) — revogação de sessões na troca de senha imposta pelo SERVIDOR.
 *
 * Antes, revogar as outras sessões ao trocar a senha dependia do cliente
 * passar `revokeOtherSessions: true` (ChangePasswordGate.tsx e Settings.tsx
 * passam; um chamador direto da API — curl, script, cliente antigo — que
 * omitisse o flag ou passasse `false` trocava a senha e deixava TODAS as
 * sessões anteriores vivas até expirarem naturalmente (7 dias), inclusive
 * uma sessão aberta com a senha temporária no fluxo de troca obrigatória
 * (DEM-20261211-005) e uma sessão comprometida no fluxo comum. O reset por
 * e-mail já revogava tudo no servidor (`revokeSessionsOnPasswordReset`);
 * a troca autenticada, não.
 *
 * Agora o hook `after` de `/change-password` em src/lib/auth.ts revoga no
 * servidor, independente do flag do cliente. Este módulo é a decisão pura:
 * qual sessão poupar (a que fez a troca, ou a nova emitida pela lib quando
 * o cliente pediu revogação) e o filtro de exclusão correspondente.
 *
 * Sem sessão identificável na forma esperada, o filtro revoga TODAS as
 * sessões do usuário (fail-closed): a senha já foi trocada, o custo é um
 * novo login — nunca deixar sessão anterior viva por dado malformado.
 */

interface SessionContextLike {
  session?: { id?: unknown } | null;
  user?: { id?: unknown } | null;
}

function validId(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

/**
 * Sessão a poupar após a troca: a nova emitida pela lib
 * (`ctx.context.newSession`, quando `revokeOtherSessions: true` derrubou
 * todas e reemitiu uma) tem precedência sobre a sessão chamadora
 * (`ctx.context.session`). Fora da forma string não-vazia, não poupa nada.
 */
export function resolveSessionIdToKeep(
  session: SessionContextLike | null | undefined,
  newSession: SessionContextLike | null | undefined,
): string | null {
  return validId(newSession?.session?.id) ?? validId(session?.session?.id);
}

/**
 * Filtro `where` do `prisma.session.deleteMany` da revogação: sempre
 * escopado ao usuário da troca; poupa só a sessão identificada acima.
 * `keepSessionId` nulo/malformado revoga todas (fail-closed).
 */
export function sessionRevocationWhere(
  userId: string,
  keepSessionId: unknown,
): { userId: string; id?: { not: string } } {
  const keep = validId(keepSessionId);
  return keep ? { userId, id: { not: keep } } : { userId };
}
