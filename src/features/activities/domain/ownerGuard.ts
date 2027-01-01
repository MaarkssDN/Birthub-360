import { AppError } from '../../../shared/middlewares/errorHandler.js';

/**
 * `Activity.owner` é texto livre (não FK para `User`) de propósito — o formulário humano
 * (`ActivityList.tsx`) deixa digitar qualquer responsável, e isso é legítimo. O que não é
 * legítimo é um nome fabricado usado como substituto de "sem responsável real conhecido" — ver
 * AGENTS.md > "Dados reais x demonstração" ("nenhuma métrica comercial pode ser fabricada para
 * preencher a interface") e a mission do Agente 04 ("não usar... fallback que mascara ausência de
 * owner"). Já foi encontrado pelo menos um chamador fazendo isso (ferramenta de IA em
 * `src/features/intelligence/tools/opsTools.ts`, que cria uma tarefa PARA UM CLOSER/SDR HUMANO
 * executar depois, mas atribui o dono como 'Enxame de IA do Hub' quando nenhum owner é informado —
 * ver `.agents/handoffs/onda-7/04-para-07-owner-fabricado-follow-up-ia.md`). Esta lista bloqueia
 * esses valores na origem, para qualquer chamador presente ou futuro (usado tanto pela camada
 * legada `activity.service.ts` quanto pela `ActivityUseCases` que a rota `/api/activities`
 * realmente usa — ver DI em `shared/di/setup.ts` — para não deixar a checagem valendo só num dos
 * dois caminhos).
 */
const FORBIDDEN_PLACEHOLDER_OWNERS = new Set([
  'enxame de ia atlas',
  'enxame de ia atlasgr',
  'enxame de ia birthhub360',
  'enxame de ia birth hub 360',
  'enxame de ia birthhub 360',
  'enxame de ia do hub',
  'vendedor',
  'vendedor 1',
  'vendedor padrão',
  'vendedor genérico',
]);

/**
 * Chave de comparação do owner (lembretes/iCal e guard de placeholder):
 * caixa, acento e espaçamento variam entre o cadastro da atividade e o
 * nome do usuário autenticado. Cópia de PDF/planilha/página também traz
 * caractere invisível (zero-width/BOM/hífen suave) e largura total
 * (fullwidth/NBSP) — sem dobrar/remover, o dono real não casava consigo
 * mesmo e lembretes/feed voltavam vazios, e o placeholder passava no
 * guard com a mesma variação cosmética. Nenhum desses caracteres é
 * válido num nome/e-mail, então a presença é sempre artefato de cópia.
 * Pontuação é preservada: "maria.silva@" e "maria-silva@" são caixas
 * distintas e não podem colidir na chave.
 */
export function normalizeOwnerKey(owner: string): string {
  return owner
    .normalize('NFKC')
    .replace(/[\u00ad\u200b-\u200d\ufeff]/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Guard ainda trata separador/pontuação de borda como variação cosmética
 * do placeholder ("vendedor-padrão", "Vendedor 1.", "(vendedor)"): a
 * lista existe para bloquear o nome fabricado, não a grafia exata dele.
 * Só no guard — na chave de lembretes/iCal a pontuação distingue donos.
 */
function ownerGuardKey(owner: string): string {
  return normalizeOwnerKey(owner)
    .replace(/[._\-/]+/g, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const FORBIDDEN_PLACEHOLDER_OWNER_KEYS = new Set(
  [...FORBIDDEN_PLACEHOLDER_OWNERS].map(ownerGuardKey),
);

export function assertRealOwner(owner: string): void {
  // Só-espaços/só-invisível: a chave normalizada é vazia e não está na
  // lista de placeholders — sem esta trava, gravava responsável em
  // branco (some de lembretes/iCal) para chamador fora do schema zod.
  if (!ownerGuardKey(owner) || FORBIDDEN_PLACEHOLDER_OWNER_KEYS.has(ownerGuardKey(owner))) {
    throw new AppError(
      `"${owner}" não é um responsável real — informe a pessoa de fato responsável por esta atividade, sem usar um nome de preenchimento.`,
      422,
    );
  }
}
