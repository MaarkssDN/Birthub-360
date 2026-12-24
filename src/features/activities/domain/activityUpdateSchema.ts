import { ACTIVITY_STATUS, activityEnumText, activitySchema } from '../../../lib/zod.js';

/**
 * Schema do PUT (update parcial) de atividade.
 *
 * `activitySchema.partial()` NÃO serve aqui: o `status` do schema de criação tem
 * `.default('Pendente')` e o `partial()` preserva o default — um PUT sem `status`
 * (ex.: só `observations`) saía da validação com `status: 'Pendente'` injetado e
 * ressuscitava atividade Concluída/Cancelada para Pendente (com evento de timeline),
 * além de derrotar o 400 de "nenhum campo para atualizar" do use case (PUT `{}` virava
 * `{ status: 'Pendente' }`). Aqui o status é opcional de verdade, sem default.
 */
export const activityUpdateSchema = activitySchema
  .omit({ status: true })
  .partial()
  .extend({ status: activityEnumText(ACTIVITY_STATUS).optional() });
