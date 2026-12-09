/**
 * Erro de domínio das Atividades, seguro para o navegador.
 *
 * Motivo (R-Q6-5): `activityDate.ts` é importado tanto pelo servidor
 * (`PrismaActivityRepository`, `activity.service`) quanto pelo navegador
 * (`ActivityList.tsx`, via `localDateOnlyToIso`/`toLocalDateInputValue`).
 * Ele importava `AppError` de `src/shared/middlewares/errorHandler.js`, que
 * puxa `src/config/env.ts` → `dotenv/config` → `@prisma/client`/`pino` para
 * dentro do chunk do navegador. Na avaliação do módulo, o `dotenv` executa
 * `process.argv.reduce(...)` com `process.argv === undefined` no browser e
 * lança `TypeError: Cannot read properties of undefined (reading 'reduce')`,
 * derrubando o `React.lazy` do `ActivityList` e acionando o `ErrorBoundary`
 * em `/app/activities` para todos os usuários.
 *
 * Esta classe tem o MESMO contrato observável do `AppError` (mensagem,
 * `statusCode`, `details` opcional) e NENHUMA dependência de servidor, então
 * pode ser lançada dos dois lados. No servidor, o `errorHandler` genérico
 * (`src/shared/middlewares/errorHandler.ts`) já mapeia qualquer erro com
 * `statusCode` válido para o status correspondente — um `ActivityError` 400
 * continua respondendo `400 VALIDATION_ERROR`, como antes.
 *
 * NÃO importar nada de `src/shared/middlewares/`, `src/config/` ou
 * `src/lib/` aqui: qualquer import de servidor reintroduz o vazamento.
 */
export class ActivityError extends Error {
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(message: string, statusCode: number = 400, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype); // restore prototype chain
  }
}
