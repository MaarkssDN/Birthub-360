// Fixture de teste da regra birthub.no-raw-unsafe-query.
// Não é código do produto: serve para `semgrep --test`. Não importar daqui.
declare const db: {
  $queryRawUnsafe: (sql: string) => Promise<unknown>;
  $executeRawUnsafe: (sql: string) => Promise<unknown>;
  $queryRaw: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
};
declare const userInput: string;

// ruleid: birthub.no-raw-unsafe-query
await db.$queryRawUnsafe(`SELECT * FROM leads WHERE name = '${userInput}'`);

// ruleid: birthub.no-raw-unsafe-query
await db.$executeRawUnsafe(`DELETE FROM leads WHERE id = '${userInput}'`);

// ruleid: birthub.no-raw-unsafe-query
await db.$queryRawUnsafe<Array<{ id: string }>>(
  `SELECT id FROM leads WHERE name = '${userInput}'`,
);

// ok: birthub.no-raw-unsafe-query
await db.$queryRaw`SELECT * FROM leads WHERE name = ${userInput}`;
