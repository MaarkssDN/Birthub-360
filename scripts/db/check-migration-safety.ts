/**
 * Non-Destructive Migration Safety Gate — BirthHub 360
 *
 * Scans all migration SQL files in prisma/migrations/ to detect destructive commands:
 * - DROP TABLE
 * - DROP COLUMN
 * - DROP CONSTRAINT
 * - ALTER TABLE ... DROP
 *
 * Migrations novas (timestamp posterior ao corte abaixo) também são
 * reprovadas por padrões de risco que o gate não enxergava (auditoria
 * Vera 12, 2027-01-01): ADD CONSTRAINT sem NOT VALID (validação sob
 * ACCESS EXCLUSIVE — caso real 20261217010000), CREATE INDEX sem
 * CONCURRENTLY em tabela preexistente (bloqueia escrita), RENAME,
 * ALTER COLUMN ... TYPE, TRUNCATE e DELETE/UPDATE sem WHERE.
 * Migrations aplicadas são imutáveis e não são rejulgadas.
 *
 * Enforces strict 'Expand -> Migrate -> Contract' policy.
 * Historical migrations applied prior to Phase 1 governance are whitelisted in FROZEN_HISTORICAL_DROPS.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// 15 historical migrations cataloged in TECH_DEBT_REMEDIATION_PLAN.md and audit,
// plus 4 migrations already applied on main that predate the `-- ROLLBACK:` block
// rule (runbook MIGRATION_ROLLBACK.md Passo 4 é prospectivo — "a partir de agora").
// Migrations aplicadas são imutáveis (prisma/AGENTS.md), portanto ficam congeladas
// aqui; o gate de `-- ROLLBACK:` vale somente para migrations NOVAS.
export const FROZEN_HISTORICAL_DROPS = new Set([
  '20260717141021_add_lead_enrichment',
  '20260717183411_sprint3_5_enums_and_cleanup',
  '20260720235926_sync_accumulated_schema_drift',
  '20260721113210_user_passwordhash_optional',
  '20260804203000_bitrix_sync_rule_lead_source',
  '20260805220000_two_funnels_and_bitrix_fields',
  '20260810130000_remove_knowledge_document',
  '20260817134959_onda11_db_cleanup',
  '20260827200000_drop_dead_ai_governance_models',
  '20260828040000_drop_contact_pii_hash_dec01_superseded',
  '20260908020000_multi_cargo_agent_governance_foundation',
  '20260908090000_public_booking_link_create_and_rls',
  '20260909131444_saved_view',
  '20260913000100_notes_cross_entity_and_attachments',
  '20260918151000_remove_legacy_nba_shadow_domain',
  // Aplicadas em main antes da regra do bloco `-- ROLLBACK:` (imutáveis):
  '20261020240000_lgpd_tenant_key_envelope_cascade_hardening',
  '20261021000000_lgpd_chain_restrict_org_no_app_delete',
  '20261021010000_langgraph_checkpoint_tables',
  '20261112000000_tenant_fk_cascade_to_restrict',
]);

const DESTRUCTIVE_PATTERNS = [
  /\bDROP\s+TABLE\s+(?!IF\s+EXISTS\s+"_)/i,
  /\bALTER\s+TABLE\s+.*\bDROP\s+COLUMN\b/i,
  /\bALTER\s+TABLE\s+.*\bDROP\s+(?!CONSTRAINT\s+IF\s+EXISTS)\b/i,
];

// Marker exigido pelo runbook docs/security/runbooks/MIGRATION_ROLLBACK.md (Passo 4):
// toda migration nova classificada como destrutiva deve nascer com um bloco
// `-- ROLLBACK:` comentado no próprio migration.sql. O gate automatizado exige o
// marcador; a aprovação formal (justificativa + snapshot + DBA) continua humana
// conforme docs/architecture/MIGRATION_SAFETY_POLICY.md seção 3.
// Aceita as formas já usadas nas migrations aplicadas: `-- ROLLBACK:`,
// `-- ROLLBACK (manual, ...):` e `-- Rollback:`. Exigir só a primeira forma
// reprovaria migrations novas que seguem o padrão real do repositório.
const ROLLBACK_BLOCK_PATTERN = /^\s*--\s*ROLLBACK\b/im;

// Corte prospectivo dos padrões de risco: última migration aplicada na main
// quando a auditoria Vera 12 (2027-01-01) nomeou os defeitos. Só migrations
// com timestamp posterior são julgadas pelos padrões novos; as aplicadas são
// imutáveis (checksum em `_prisma_migrations`) e não podem ser corrigidas.
export const RISKY_PATTERNS_CUTOFF_TIMESTAMP = '20261217010000';

/**
 * Divide o SQL em statements respeitando blocos DO $$ ... $$ (que contêm
 * `;` internos) e removendo comentários de linha. Suficiente para os
 * padrões do gate; não é um parser SQL completo.
 */
export function splitSqlStatements(sqlContent: string): string[] {
  const withoutComments = sqlContent
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  const statements: string[] = [];
  let current = '';
  let inDollarQuote = false;
  for (let i = 0; i < withoutComments.length; i++) {
    if (withoutComments.startsWith('$$', i)) {
      inDollarQuote = !inDollarQuote;
      current += '$$';
      i++;
      continue;
    }
    const char = withoutComments[i];
    if (char === ';' && !inDollarQuote) {
      if (current.trim() !== '') statements.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim() !== '') statements.push(current.trim());
  return statements;
}

const RISKY_STATEMENT_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    // ADD CONSTRAINT CHECK/FK sem NOT VALID valida a tabela inteira sob
    // ACCESS EXCLUSIVE e, se houver linha inválida, derruba o deploy sem
    // diagnóstico. Padrão correto do repo: NOT VALID + VALIDATE CONSTRAINT.
    pattern: /\bADD\s+CONSTRAINT\b(?![\s\S]*\bNOT\s+VALID\b)/i,
    reason: 'ADD CONSTRAINT sem NOT VALID (use NOT VALID + VALIDATE CONSTRAINT)',
  },
  { pattern: /\bALTER\s+TABLE\b[\s\S]*\bRENAME\b/i, reason: 'RENAME quebra código antigo em deploy/rollback' },
  {
    pattern: /\bALTER\s+TABLE\b[\s\S]*\bALTER\s+COLUMN\b[\s\S]*\bTYPE\b/i,
    reason: 'ALTER COLUMN TYPE pode reescrever a tabela e perder dado',
  },
  { pattern: /^\s*TRUNCATE\b/i, reason: 'TRUNCATE apaga todos os dados da tabela' },
  {
    pattern: /^\s*DELETE\s+FROM\b(?![\s\S]*\bWHERE\b)/i,
    reason: 'DELETE sem WHERE apaga todos os dados da tabela',
  },
  {
    pattern: /^\s*UPDATE\b(?![\s\S]*\bWHERE\b)/i,
    reason: 'UPDATE sem WHERE reescreve todas as linhas da tabela',
  },
];

/**
 * Padrões de risco (lock longo / perda de dado) em uma migration nova.
 * CREATE INDEX sem CONCURRENTLY só é risco em tabela preexistente; índice
 * em tabela criada na mesma migration é inofensivo.
 */
export function findRiskyStatements(sqlContent: string): string[] {
  const statements = splitSqlStatements(sqlContent);
  const createdTables = new Set<string>();
  for (const statement of statements) {
    const created =
      /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:"?[\w]+"?\.)?"?([\w]+)"?/i.exec(statement);
    if (created) createdTables.add(created[1].toLowerCase());
  }

  const risky: string[] = [];
  for (const statement of statements) {
    const index =
      /\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+(CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?(?:(?:"[^"]+"|[\w]+)\s+)?ON\s+(?:ONLY\s+)?(?:"?[\w]+"?\.)?"?([\w]+)"?/i.exec(
      statement,
    );
    if (index && !index[1] && !createdTables.has(index[2].toLowerCase())) {
      risky.push(
        `${statement.replace(/\s+/g, ' ')} -- CREATE INDEX sem CONCURRENTLY em tabela preexistente bloqueia escrita`,
      );
      continue;
    }
    // ADD CONSTRAINT em tabela criada na mesma migration valida tabela
    // vazia: sem lock relevante nem linha inválida possível.
    const addConstraintTable =
      /\bALTER\s+TABLE\s+(?:ONLY\s+)?(?:"?[\w]+"?\.)?"?([\w]+)"?[\s\S]*\bADD\s+CONSTRAINT\b/i.exec(
        statement,
      )?.[1];
    if (addConstraintTable && createdTables.has(addConstraintTable.toLowerCase())) continue;
    for (const { pattern, reason } of RISKY_STATEMENT_PATTERNS) {
      if (pattern.test(statement)) {
        risky.push(`${statement.replace(/\s+/g, ' ')} -- ${reason}`);
        break;
      }
    }
  }
  return risky;
}

// --- Higiene de migrations (item 20 do Mapa da Plataforma) ---
// Migrations aplicadas são imutáveis: renomear uma pasta já aplicada quebra o
// histórico `_prisma_migrations` de todo banco que a executou. Por isso os
// problemas históricos abaixo ficam congelados em allowlist e o gate só
// reprova violações NOVAS:
// - 5 timestamps duplicados (10 migrations): a ordem entre pares com o mesmo
//   timestamp é a ordem lexicográfica do nome completo, determinística, mas
//   frágil para revisão humana; nenhuma migration nova pode reutilizar um
//   timestamp existente (nem criar um terceiro membro num par congelado).
// - 1 migration.sql vazio já aplicado (no-op registrado no histórico).
export const FROZEN_DUPLICATE_TIMESTAMPS = new Set([
  '20260802220000',
  '20260810120000',
  '20260920010000',
  '20261012000000',
  '20261120120000',
]);

export const FROZEN_EMPTY_MIGRATIONS = new Set(['20260925000002_create_voice_hub_tables']);

const MIGRATION_NAME_PATTERN = /^(\d{14})_[a-z0-9_]+$/;

/**
 * Audita a higiene estrutural de prisma/migrations (sem banco):
 * formato do nome, timestamp duplicado novo, migration.sql ausente ou vazio
 * e SQL solto na raiz do repositório (ex.: o antigo `migrate.sql`, que não
 * era aplicado por nenhum caminho e só gerava dúvida sobre a fonte da verdade).
 */
export function auditMigrationHygiene(migrationsDir: string, rootDir: string): string[] {
  const violations: string[] = [];
  const entries = readdirSync(migrationsDir)
    .filter((entry) => statSync(join(migrationsDir, entry)).isDirectory())
    .sort();

  const byTimestamp = new Map<string, string[]>();
  for (const entry of entries) {
    const match = MIGRATION_NAME_PATTERN.exec(entry);
    if (!match) {
      violations.push(`${entry}: nome fora do padrão <14 dígitos>_<snake_case>`);
      continue;
    }
    const group = byTimestamp.get(match[1]) ?? [];
    group.push(entry);
    byTimestamp.set(match[1], group);

    const sqlPath = join(migrationsDir, entry, 'migration.sql');
    let sqlContent: string;
    try {
      sqlContent = readFileSync(sqlPath, 'utf-8');
    } catch {
      violations.push(`${entry}: migration.sql ausente`);
      continue;
    }
    if (sqlContent.trim() === '' && !FROZEN_EMPTY_MIGRATIONS.has(entry)) {
      violations.push(
        `${entry}: migration.sql vazio (migration nova precisa de SQL ou não deve existir)`,
      );
    }
  }

  for (const [timestamp, group] of byTimestamp) {
    const allowed = FROZEN_DUPLICATE_TIMESTAMPS.has(timestamp) ? 2 : 1;
    if (group.length > allowed) {
      violations.push(
        `timestamp ${timestamp} usado por ${group.length} migrations (${group.join(', ')}); ` +
          'migration nova deve usar timestamp único e posterior ao último existente',
      );
    }
  }

  for (const entry of readdirSync(rootDir)) {
    if (entry.endsWith('.sql') && statSync(join(rootDir, entry)).isFile()) {
      violations.push(
        `${entry}: SQL solto na raiz do repositório não é aplicado por nenhum caminho; ` +
          'mudança de schema entra como migration em prisma/migrations/',
      );
    }
  }

  return violations;
}

export interface SafetyCheckResult {
  migrationName: string;
  isHistorical: boolean;
  hasRollbackBlock: boolean;
  destructiveQueries: string[];
  passed: boolean;
}

export function auditMigrations(migrationsDir: string): SafetyCheckResult[] {
  const results: SafetyCheckResult[] = [];
  const entries = readdirSync(migrationsDir);

  for (const entry of entries) {
    const fullPath = join(migrationsDir, entry);
    if (!statSync(fullPath).isDirectory()) continue;

    const sqlPath = join(fullPath, 'migration.sql');
    let sqlContent = '';
    try {
      sqlContent = readFileSync(sqlPath, 'utf-8');
    } catch {
      continue;
    }

    const destructiveQueries: string[] = [];
    const lines = sqlContent.split('\n');

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('--')) continue; // Skip comments
      // Skip policy drops: DROP POLICY IF EXISTS
      if (/\bDROP\s+POLICY\b/i.test(trimmed)) continue;

      for (const pattern of DESTRUCTIVE_PATTERNS) {
        if (pattern.test(trimmed)) {
          destructiveQueries.push(trimmed);
          break;
        }
      }
    }

    // Padrões de risco só julgam migrations novas (posteriores ao corte);
    // entram como destrutivas, então um bloco `-- ROLLBACK:` as aprova no
    // gate automatizado como as demais (aprovação formal segue humana).
    const timestamp = MIGRATION_NAME_PATTERN.exec(entry)?.[1];
    if (timestamp && timestamp > RISKY_PATTERNS_CUTOFF_TIMESTAMP) {
      destructiveQueries.push(...findRiskyStatements(sqlContent));
    }

    const isHistorical = FROZEN_HISTORICAL_DROPS.has(entry);
    const hasRollbackBlock = ROLLBACK_BLOCK_PATTERN.test(sqlContent);
    // Migration destrutiva nova passa o gate automatizado somente se declarar o
    // plano de rollback (`-- ROLLBACK:`). Migrações históricas congeladas são
    // imutáveis e já aplicadas — permanecem whitelisted.
    const passed = destructiveQueries.length === 0 || isHistorical || hasRollbackBlock;

    results.push({
      migrationName: entry,
      isHistorical,
      hasRollbackBlock,
      destructiveQueries,
      passed,
    });
  }

  return results;
}

export function runMigrationSafetyGate(): void {
  const migrationsDir = join(process.cwd(), 'prisma', 'migrations');
  console.log(`[MIGRATION-SAFETY] Auditing migrations in: ${migrationsDir}`);

  const results = auditMigrations(migrationsDir);
  const violations = results.filter((r) => !r.passed);
  const hygieneViolations = auditMigrationHygiene(migrationsDir, process.cwd());

  console.log(`[MIGRATION-SAFETY] Scanned ${results.length} migrations.`);
  console.log(
    `[MIGRATION-SAFETY] Frozen historical migrations with accepted DROP: ${FROZEN_HISTORICAL_DROPS.size}`,
  );
  console.log(
    `[MIGRATION-SAFETY] Frozen duplicate timestamps: ${FROZEN_DUPLICATE_TIMESTAMPS.size}; frozen empty migrations: ${FROZEN_EMPTY_MIGRATIONS.size}`,
  );

  if (hygieneViolations.length > 0) {
    console.error('\n❌ [MIGRATION-SAFETY] MIGRATION HYGIENE VIOLATIONS DETECTED:');
    for (const v of hygieneViolations) {
      console.error(`  - ${v}`);
    }
    console.error(
      '\nMigrations aplicadas são imutáveis; corrija apenas a migration nova (nome/timestamp/conteúdo).\n',
    );
    process.exit(1);
  }

  if (violations.length > 0) {
    console.error('\n❌ [MIGRATION-SAFETY] UNAPPROVED DESTRUCTIVE MIGRATIONS DETECTED:');
    for (const v of violations) {
      console.error(`  - ${v.migrationName}:`);
      for (const q of v.destructiveQueries) {
        console.error(`      ${q}`);
      }
      if (!v.hasRollbackBlock) {
        console.error(
          '      -> missing `-- ROLLBACK:` block (required by docs/security/runbooks/MIGRATION_ROLLBACK.md Passo 4)',
        );
      }
    }
    console.error(
      '\nPolicy violation: Destructive migrations require a `-- ROLLBACK:` block; non-destructive changes should follow the Expand -> Migrate -> Contract pattern.',
    );
    console.error('See docs/architecture/MIGRATION_SAFETY_POLICY.md for details.\n');
    process.exit(1);
  }

  console.log(
    '✅ [MIGRATION-SAFETY] All migrations comply with Non-Destructive Expand/Migrate/Contract policies.',
  );
}

if (
  process.argv[1]?.endsWith('check-migration-safety.ts') ||
  process.argv[1]?.endsWith('check-migration-safety.js')
) {
  runMigrationSafetyGate();
}
