// scripts/backfill-session-token-hash.ts — Item 34b, janela de transição (≤7 dias).
//
// Migra sessões legadas (token em claro, tokenHash NULL) para tokenHash (HMAC) + token
// cifrado (enc:v1:), em lotes progressivos, sem derrubar sessão viva: o cookie continua com
// o token cru e a próxima requisição casa por tokenHash (ou pela perna legada do fallback,
// se ler no instante anterior ao update). Desenho: ITEM34B-PIETRO-DESENHO.md §6.
//
// - Dry-run por padrão; escrita só com --apply E AUTH_TOKEN_BACKFILL_ENABLED=true
//   (kill switch checado entre lotes: desligar pausa em ≤1 lote, sem estado inconsistente).
// - Idempotente: tokenHash IS NULL é o marcador; re-rodar é no-op p/ migradas; matar no
//   meio e retomar é seguro; dois backfills simultâneos disputam pela condição atômica.
// - Update atômico condicional por linha (id + tokenHash IS NULL + token original): se
//   login/logout/outro backfill mexeu na linha, rowCount=0 (conflito contado) e ela é
//   reavaliada depois — nunca sobrescrita. expiresAt/updatedAt intocados: migrar não
//   renova nem encurta sessão.
// - Expiradas NÃO são migradas: apagadas em lote separado (só no --apply, contado).
// - `pg` direto (não o prisma estendido, que reescreveria where.token): session está na
//   allowlist de bypass (BYPASS_RLS_ALLOWED_MODELS), então app.bypass_rls='on' na sessão
//   enxerga todas as linhas; sem isso, FORCE RLS devolveria 0 em silêncio (lição item 16).
// - Nunca loga token/hash/identifier: só contadores (pendentes/migradas/expiradas/
//   conflitos/erros). Canal de alerta operacional: AUTH_TOKEN_ALERT_EMAIL (configurável,
//   sem e-mail hardcoded) + log estruturado do interceptor; este script só imprime resumo.
//
// Uso: DATABASE_URL=... AUTH_TOKEN_INDEX_KEY=... CREDENTIALS_ENCRYPTION_KEY=... \
//   npx tsx scripts/backfill-session-token-hash.ts [--apply] [--batch=500] [--pause-ms=250]

import pg from 'pg';
import { sessionTokenHash } from '../src/lib/crypto/authTokenIndex.js';
import { encryptField } from '../src/lib/crypto/secretFields.js';

const { Pool } = pg;

const apply = process.argv.includes('--apply');
const batchArg = process.argv.find((a) => a.startsWith('--batch='));
const pauseArg = process.argv.find((a) => a.startsWith('--pause-ms='));
const BATCH_SIZE = Math.min(Math.max(Number(batchArg?.split('=')[1] ?? 500) || 500, 1), 5000);
const PAUSE_MS = Math.max(Number(pauseArg?.split('=')[1] ?? 250) || 0, 0);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) throw new Error('DATABASE_URL é obrigatória.');
  if (apply && process.env.AUTH_TOKEN_BACKFILL_ENABLED !== 'true') {
    throw new Error(
      'AUTH_TOKEN_BACKFILL_ENABLED=true é obrigatório para --apply (kill switch da janela 34b). Dry-run não precisa.',
    );
  }

  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  const client = await pool.connect();
  const counters = { pendentes: 0, migradas: 0, expiradasApagadas: 0, conflitos: 0, erros: 0 };

  try {
    await client.query(`SELECT set_config('app.bypass_rls', 'on', false)`);

    const { rows: pendingRows } = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM "session"
        WHERE "tokenHash" IS NULL AND "expiresAt" > now()`,
    );
    counters.pendentes = Number(pendingRows[0]?.count ?? 0);
    const { rows: expiredRows } = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM "session"
        WHERE "tokenHash" IS NULL AND "expiresAt" <= now()`,
    );
    const expiradas = Number(expiredRows[0]?.count ?? 0);
    console.log(
      `[backfill-session-token-hash] modo=${apply ? 'APPLY' : 'DRY-RUN'} pendentes=${counters.pendentes} expiradas=${expiradas} lote=${BATCH_SIZE}`,
    );
    if (!apply) {
      console.log('[backfill-session-token-hash] dry-run: nenhuma escrita. Use --apply na janela.');
      return;
    }

    // Expiradas legadas: apaga sem migrar (contado).
    const deleted = await client.query(
      `DELETE FROM "session" WHERE "tokenHash" IS NULL AND "expiresAt" <= now()`,
    );
    counters.expiradasApagadas = deleted.rowCount ?? 0;

    let cursor = '';
    for (;;) {
      if (process.env.AUTH_TOKEN_BACKFILL_ENABLED !== 'true') {
        console.log('[backfill-session-token-hash] kill switch desligado — pausando entre lotes.');
        break;
      }
      const { rows } = await client.query<{ id: string; token: string }>(
        `SELECT id, token FROM "session"
          WHERE "tokenHash" IS NULL AND "expiresAt" > now() AND id > $1
          ORDER BY id ASC LIMIT $2`,
        [cursor, BATCH_SIZE],
      );
      if (rows.length === 0) break;
      cursor = rows[rows.length - 1].id;

      for (const row of rows) {
        try {
          if (row.token.startsWith('enc:v1:')) {
            // Cifrado sem hash = anomalia (criado fora do interceptor): não inventar hash
            // sobre ciphertext; conta como erro p/ relatório de resíduos.
            counters.erros += 1;
            continue;
          }
          const updated = await client.query(
            `UPDATE "session"
                SET token = $2, "tokenHash" = $3
              WHERE id = $1 AND "tokenHash" IS NULL AND token = $4`,
            [row.id, encryptField(row.token), sessionTokenHash(row.token), row.token],
          );
          if ((updated.rowCount ?? 0) === 1) counters.migradas += 1;
          else counters.conflitos += 1;
        } catch {
          counters.erros += 1;
        }
      }
      console.log(
        `[backfill-session-token-hash] lote ok migradas=${counters.migradas} conflitos=${counters.conflitos} erros=${counters.erros}`,
      );
      if (PAUSE_MS > 0) await sleep(PAUSE_MS);
    }

    const { rows: remainingRows } = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM "session"
        WHERE "tokenHash" IS NULL AND "expiresAt" > now()`,
    );
    console.log(
      `[backfill-session-token-hash] resumo ${JSON.stringify({ ...counters, pendentesRestantes: Number(remainingRows[0]?.count ?? 0) })}`,
    );
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(
    '[backfill-session-token-hash] falhou:',
    error instanceof Error ? error.message : error,
  );
  process.exit(1);
});
