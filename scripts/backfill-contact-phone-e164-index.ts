// scripts/backfill-contact-phone-e164-index.ts
//
// Backfill dos índices cegos E.164 de Contact (dedup fatia 1b, Pietro 11):
// popula phoneE164Index/whatsappE164Index das linhas gravadas antes do
// interceptor passar a calculá-los. Fora da migração (Vera 12): DDL primeiro,
// código gravando, backfill progressivo, e a regra E.164 do dedup só liga
// com pendentes zerados.
//
// Escopado por tenant (Nilo 13): --organizationId=<id> processa só aquela
// organização; sem a flag, itera as organizações uma a uma setando
// app.current_tenant_id por organização (Contact nunca aceitou bypass_rls —
// mesmo padrão de scripts/security/backfill-contact-pii.ts; bypass só para
// listar Organization). phone/whatsapp são ciphertext enc:v1: — decifra em
// memória só para calcular o HMAC; nenhum número nem índice completo vai
// para log, só contadores.
//
// Idempotente: por padrão só toca linha com phone/whatsapp presente e o
// índice correspondente NULL. Número que não normaliza continua NULL e é
// contado como inválido a cada rodada (declarado, nunca chute). --force
// recalcula todas as linhas com phone/whatsapp (rotação de chave).
// Kill switch: DEDUP_E164_BACKFILL_KILL_SWITCH=1 aborta antes de qualquer
// escrita. Dry-run é o padrão; escrita só com --apply.
//
// Uso: DATABASE_URL=... PII_BLIND_INDEX_KEY=... CREDENTIALS_ENCRYPTION_KEY=...
//   npx tsx scripts/backfill-contact-phone-e164-index.ts [--apply]
//     [--organizationId=<id>] [--force] [--batch-size=500]

import pg from 'pg';
import { computeContactPiiIndexes } from '../src/lib/crypto/piiIndex.js';
import { decryptField } from '../src/lib/crypto/secretFields.js';

const { Pool } = pg;

export interface BackfillArgs {
  apply: boolean;
  force: boolean;
  organizationId: string | null;
  batchSize: number;
}

export function parseBackfillArgs(argv: string[]): BackfillArgs {
  const orgArg = argv.find((a) => a.startsWith('--organizationId='));
  const batchArg = argv.find((a) => a.startsWith('--batch-size='));
  const batchSize = batchArg ? Number.parseInt(batchArg.split('=')[1], 10) : 500;
  return {
    apply: argv.includes('--apply'),
    force: argv.includes('--force'),
    organizationId: orgArg ? orgArg.split('=')[1] : null,
    batchSize: Number.isFinite(batchSize) && batchSize > 0 ? batchSize : 500,
  };
}

export interface E164RowPlan {
  phoneE164Index: string | null;
  whatsappE164Index: string | null;
  /** Campos com valor presente mas que não normalizam (ficam NULL). */
  invalidFields: number;
  /** Campos que este plano gravaria (índice calculado não-nulo). */
  writableFields: number;
}

/** Plano puro por linha — testável sem banco. Valores já decifrados. */
export function planE164Row(row: { phone: string | null; whatsapp: string | null }): E164RowPlan {
  const indexes = computeContactPiiIndexes({ phone: row.phone, whatsapp: row.whatsapp });
  let invalidFields = 0;
  let writableFields = 0;
  if (row.phone) {
    if (indexes.phoneE164Index) writableFields++;
    else invalidFields++;
  }
  if (row.whatsapp) {
    if (indexes.whatsappE164Index) writableFields++;
    else invalidFields++;
  }
  return {
    phoneE164Index: indexes.phoneE164Index,
    whatsappE164Index: indexes.whatsappE164Index,
    invalidFields,
    writableFields,
  };
}

type ContactRow = {
  id: string;
  phone: string | null;
  whatsapp: string | null;
  phoneE164Index: string | null;
  whatsappE164Index: string | null;
};

async function main() {
  if (process.env.DEDUP_E164_BACKFILL_KILL_SWITCH === '1') {
    console.log('[backfill-e164] kill switch ativo — nenhuma leitura/escrita.');
    return;
  }
  const args = parseBackfillArgs(process.argv.slice(2));
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) throw new Error('DATABASE_URL é obrigatória.');

  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  const client = await pool.connect();
  try {
    await client.query(`SELECT set_config('app.bypass_rls', 'on', false)`);
    const orgs = args.organizationId
      ? [{ id: args.organizationId }]
      : (await client.query<{ id: string }>(`SELECT id FROM "Organization" ORDER BY id ASC`)).rows;

    let pendentes = 0;
    let migrados = 0;
    let invalidos = 0;

    for (const org of orgs) {
      await client.query(`SELECT set_config('app.current_tenant_id', $1, false)`, [org.id]);
      let lastId = '';
      for (;;) {
        const pendingFilter = args.force
          ? `(phone IS NOT NULL OR whatsapp IS NOT NULL)`
          : `((phone IS NOT NULL AND "phoneE164Index" IS NULL)
              OR (whatsapp IS NOT NULL AND "whatsappE164Index" IS NULL))`;
        const { rows } = await client.query<ContactRow>(
          `SELECT id, phone, whatsapp, "phoneE164Index", "whatsappE164Index"
             FROM "Contact"
            WHERE "organizationId" = $1 AND id > $2 AND ${pendingFilter}
            ORDER BY id ASC LIMIT $3`,
          [org.id, lastId, args.batchSize],
        );
        if (rows.length === 0) break;
        for (const row of rows) {
          pendentes++;
          const plan = planE164Row({
            phone: row.phone ? decryptField(row.phone) : null,
            whatsapp: row.whatsapp ? decryptField(row.whatsapp) : null,
          });
          invalidos += plan.invalidFields;
          if (plan.writableFields === 0) continue;
          migrados++;
          if (!args.apply) continue;
          // Grava só o campo calculado; nunca apaga índice existente com
          // null de número inválido (update parcial por campo).
          const sets: string[] = [];
          const params: unknown[] = [];
          if (plan.phoneE164Index) {
            params.push(plan.phoneE164Index);
            sets.push(`"phoneE164Index" = $${params.length}`);
          }
          if (plan.whatsappE164Index) {
            params.push(plan.whatsappE164Index);
            sets.push(`"whatsappE164Index" = $${params.length}`);
          }
          params.push(row.id, org.id);
          await client.query(
            `UPDATE "Contact" SET ${sets.join(', ')}
              WHERE id = $${params.length - 1} AND "organizationId" = $${params.length}`,
            params,
          );
        }
        lastId = rows[rows.length - 1].id;
      }
      console.log(
        `[backfill-e164] organização ${org.id} concluída — pendentes=${pendentes} migrados=${migrados} inválidos=${invalidos}`,
      );
    }
    console.log(
      `[backfill-e164] concluído${args.apply ? '' : ' (dry-run, nenhuma escrita)'} — organizações=${orgs.length} pendentes=${pendentes} migrados=${migrados} inválidos=${invalidos}`,
    );
  } finally {
    client.release();
    await pool.end();
  }
}

const isDirectRun =
  process.argv[1]?.endsWith('backfill-contact-phone-e164-index.ts') ||
  process.argv[1]?.endsWith('backfill-contact-phone-e164-index.js');
if (isDirectRun) {
  main().catch((error) => {
    console.error('[backfill-e164] falhou', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
