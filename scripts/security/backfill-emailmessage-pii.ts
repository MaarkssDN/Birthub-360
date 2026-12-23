// scripts/security/backfill-emailmessage-pii.ts
//
// Cifra em repouso (AES-256-GCM, envelope `enc:v1:`) as colunas PII de `EmailMessage`
// (fromEmail/toEmail/subject/body) para linhas gravadas ANTES da entrada
// `EmailMessage` em `ENCRYPTED_MODEL_FIELDS` (src/lib/crypto/encryptedModelFields.ts,
// ONDA-022/P1-02 — PEND-121).
//
// Mesma disciplina do backfill de Contact (scripts/security/backfill-contact-pii.ts):
// `pg` direto (não o client estendido — a cifragem da extensão só acontece em create/update
// via API, e este script É a migração); idempotente (só toca valores sem prefixo `enc:v1:`);
// leitura continua funcionando sem o script porque `decryptField` trata texto legado como
// passthrough — o que fica pendente sem ele é a CIFRA das linhas antigas, não a leitura.
//
// RLS: `EmailMessage` tem `organizationId` e segue o mesmo modelo de tenant_isolation das
// demais tabelas — o loop processa organização por organização setando
// `app.current_tenant_id` (ver comentário equivalente no script de Contact: setar só
// `app.bypass_rls` sem tenant faria o script "rodar sem erro e sem migrar linha alguma").
//
// Uso: DATABASE_URL=... CREDENTIALS_ENCRYPTION_KEY=... npx tsx scripts/security/backfill-emailmessage-pii.ts [--dry-run]

import pg from 'pg';
import { encryptField } from '../../src/lib/crypto/secretFields.js';

const { Pool } = pg;

const BATCH_SIZE = 500;
const ENC_PREFIX = 'enc:v1:';
const dryRun = process.argv.includes('--dry-run');

const PII_FIELDS = ['fromEmail', 'toEmail', 'subject', 'body'] as const;
type PiiField = (typeof PII_FIELDS)[number];

type EmailMessageRow = {
  id: string;
  organizationId: string;
  fromEmail: string;
  toEmail: string;
  subject: string | null;
  body: string | null;
};

function needsMigration(row: EmailMessageRow): boolean {
  return PII_FIELDS.some((f) => {
    const v = row[f];
    return typeof v === 'string' && v.length > 0 && !v.startsWith(ENC_PREFIX);
  });
}

function encryptRow(row: EmailMessageRow): Partial<Record<PiiField, string>> {
  const out: Partial<Record<PiiField, string>> = {};
  for (const f of PII_FIELDS) {
    const v = row[f];
    if (typeof v === 'string' && v.length > 0 && !v.startsWith(ENC_PREFIX)) {
      out[f] = encryptField(v);
    }
  }
  return out;
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error('DATABASE_URL é obrigatória.');
  }
  if (!dryRun) {
    // Fail-closed ANTES de tocar no banco: sem a chave explícita, `encryptField` cairia na
    // chave fixa de desenvolvimento quando NODE_ENV != production — cifrar PII real com chave
    // conhecida seria pior que não migrar. Exige os mesmos 32 bytes (base64) do secretFields.
    const key = process.env.CREDENTIALS_ENCRYPTION_KEY?.trim();
    if (!key || Buffer.from(key, 'base64').length !== 32) {
      throw new Error(
        'CREDENTIALS_ENCRYPTION_KEY explícita e válida (32 bytes em base64) é obrigatória fora de --dry-run.',
      );
    }
  }

  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  const client = await pool.connect();

  try {
    // `is_local=false` + `max: 1`: a mesma conexão física é reusada, então o valor de sessão
    // persiste entre queries (mesma armadilha documentada no script de Contact).
    await client.query(`SELECT set_config('app.bypass_rls', 'on', false)`);
    const { rows: orgs } = await client.query<{ id: string }>(
      `SELECT id FROM "Organization" ORDER BY id ASC`,
    );

    let scanned = 0;
    let migrated = 0;
    let skippedConcurrent = 0;

    for (const org of orgs) {
      await client.query(`SELECT set_config('app.current_tenant_id', $1, false)`, [org.id]);

      // Paginação por id para não depender de OFFSET em tabela grande.
      let lastId: string | null = null;
      for (;;) {
        const { rows } = await client.query<EmailMessageRow>(
          `SELECT id, "organizationId", "fromEmail", "toEmail", subject, body
             FROM "EmailMessage"
            WHERE "organizationId" = $1
              AND ($2::text IS NULL OR id > $2)
            ORDER BY id ASC
            LIMIT ${BATCH_SIZE}`,
          [org.id, lastId],
        );
        if (rows.length === 0) break;
        lastId = rows[rows.length - 1].id;
        scanned += rows.length;

        for (const row of rows) {
          if (!needsMigration(row)) continue;
          if (dryRun) {
            migrated++;
            continue;
          }
          const encrypted = encryptRow(row);
          // CAS + tenant: só sobrescreve se a linha continua exatamente como foi lida e é
          // desta organização — uma escrita concorrente da aplicação entre o SELECT e o
          // UPDATE não é apagada por valores velhos recifrados; a linha é contada como
          // pulada e a próxima passada (idempotente) a migra.
          const result = await client.query(
            `UPDATE "EmailMessage"
                SET "fromEmail" = $3, "toEmail" = $4, subject = $5, body = $6
              WHERE id = $1 AND "organizationId" = $2
                AND "fromEmail" IS NOT DISTINCT FROM $7
                AND "toEmail" IS NOT DISTINCT FROM $8
                AND subject IS NOT DISTINCT FROM $9
                AND body IS NOT DISTINCT FROM $10`,
            [
              row.id,
              org.id,
              encrypted.fromEmail ?? row.fromEmail,
              encrypted.toEmail ?? row.toEmail,
              encrypted.subject ?? row.subject,
              encrypted.body ?? row.body,
              row.fromEmail,
              row.toEmail,
              row.subject,
              row.body,
            ],
          );
          if (result.rowCount === 1) migrated++;
          else skippedConcurrent++;
        }
      }
    }

    console.log(
      `[backfill-emailmessage-pii] ${dryRun ? '[DRY-RUN] ' : ''}varridas=${scanned} migradas=${migrated} puladasConcorrentes=${skippedConcurrent}`,
    );
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[backfill-emailmessage-pii] falhou:', err);
  process.exit(1);
});
