import { prisma } from '../../../../lib/prisma.js';

/**
 * Formato de usuário do Bitrix já normalizado (id/nome/e-mail) — definido aqui, não em `deals.ts`,
 * porque este módulo é quem consome o tipo (`resolveOwnBitrixUserId`) e `deals.ts` já importa
 * `resolveBirthubUserIdByEmail` daqui; declarar o tipo do lado que só consome, nunca produz, evitava
 * uma dependência circular real entre os dois módulos (`no-circular`,
 * `.dependency-cruiser-known-violations.json`) sem mudar nenhum comportamento — `deals.ts` importa
 * o tipo daqui normalmente.
 */
export interface BitrixUserOption {
  id: string;
  name: string;
  email: string | null;
}

/**
 * Ponte Usuário-Birthub ↔ Usuário-Bitrix — deliberadamente SEM coluna nova no schema (Integrações
 * não cria migração própria, ver AGENTS.md raiz: "prisma/schema.prisma: somente Agente 01"). O
 * casamento é feito em tempo de requisição, por e-mail: assume que a pessoa usa o mesmo e-mail
 * corporativo nos dois sistemas — mesma premissa que já vale hoje para o convite de equipe
 * (`team.service.ts`). Sem correspondência, as funções abaixo devolvem `null` — nunca inventam um
 * vínculo. Recebe a lista de usuários do Bitrix já buscada pelo chamador (em vez de buscar aqui)
 * de propósito — `deals.ts` é quem expõe `getBitrixUsers`, e este arquivo é importado por
 * `deals.ts`/`leads.ts` para a checagem de dono no import; buscar aqui de volta criaria um ciclo
 * de import entre os dois módulos.
 */

/** Normaliza um nome para comparação tolerante: sem acento, minúsculo, espaços colapsados
 * ("João  Reis" ≡ "joao reis"). */
function normalizeName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Devolve o ASSIGNED_BY_ID (Bitrix) do usuário logado neste portal, ou `null` se não houver
 * correspondência. Ordem de resolução:
 * 1. e-mail (premissa principal — mesmo e-mail corporativo nos dois sistemas);
 * 2. nome completo, só quando `userName` é informado E bate com exatamente UM usuário ativo do
 *    Bitrix (sem acento/caixa). Cobre o caso real de o Bitrix ter o e-mail em branco ou um e-mail
 *    pessoal diferente do login da Central — nunca escolhe por aproximação quando há ambiguidade.
 */
export function resolveOwnBitrixUserId(
  bitrixUsers: BitrixUserOption[],
  userEmail: string,
  userName?: string | null,
): string | null {
  const normalized = userEmail.trim().toLowerCase();
  // Normaliza os dois lados (o produtor atual já entrega minúsculo, mas o contrato desta
  // função não garante) e exige unicidade: e-mail compartilhado/duplicado no portal é
  // ambíguo como homônimo — nunca atribui ASSIGNED_BY_ID ao primeiro da lista.
  const byEmail = bitrixUsers.filter((u) => u.email?.trim().toLowerCase() === normalized);
  if (byEmail.length === 1) return byEmail[0].id;
  if (byEmail.length > 1) return null;

  const target = userName ? normalizeName(userName) : '';
  if (!target) return null;
  const byName = bitrixUsers.filter((u) => normalizeName(u.name) === target);
  return byName.length === 1 ? byName[0].id : null;
}

/**
 * Devolve o nome (User.name) do usuário Atlas desta organização cujo e-mail bate com o
 * `bitrixEmail` informado. `null` quando não há usuário Atlas com esse e-mail (nunca fabrica um
 * nome).
 *
 * NÃO use esta função para preencher `Lead.owner` — use `resolveBirthubUserIdByEmail` abaixo.
 * `Lead.owner` precisa sempre gravar `User.id`, a mesma convenção usada por leads criados dentro
 * do app (`LeadUseCases.createLead`, `assignment.service.ts`); gravar o nome aqui é o que quebrava
 * `requireLeadOwnership` (RBAC) e duplicava vendedores no ranking de BI por owner — ver
 * `.agents/handoffs/onda-7/04-para-06-owner-bitrix-nome-nao-id.md`. Esta função continua existindo
 * porque é reexportada como parte da API pública deste módulo (`bitrix.service.ts`) e pode ter
 * consumidores futuros que precisem do nome para exibição — não porque ainda alimenta `Lead.owner`.
 */
export async function resolveBirthubUserNameByEmail(
  organizationId: string,
  bitrixEmail: string | null,
): Promise<string | null> {
  if (!bitrixEmail) return null;
  const user = await prisma.user.findFirst({
    where: { organizationId, email: { equals: bitrixEmail, mode: 'insensitive' } },
    select: { name: true },
  });
  return user?.name ?? null;
}

/**
 * Devolve o `User.id` do usuário Atlas desta organização cujo e-mail bate com o `bitrixEmail`
 * informado — use esta função (não `resolveBirthubUserNameByEmail`) para preencher `Lead.owner` no
 * import a partir de quem está marcado como responsável (ASSIGNED_BY_ID) no Bitrix, para manter a
 * mesma convenção usada por leads criados dentro do app. `null` quando não há usuário Atlas com
 * esse e-mail (o registro ainda é importado, só fica sem responsável — nunca fabrica um vínculo).
 */
export async function resolveBirthubUserIdByEmail(
  organizationId: string,
  bitrixEmail: string | null,
): Promise<string | null> {
  if (!bitrixEmail) return null;
  const user = await prisma.user.findFirst({
    where: { organizationId, email: { equals: bitrixEmail, mode: 'insensitive' } },
    select: { id: true },
  });
  return user?.id ?? null;
}
