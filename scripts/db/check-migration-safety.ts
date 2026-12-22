/**
 * Non-Destructive Migration Safety Gate — BirthHub 360
 *
 * Scans all migration SQL files in prisma/migrations/ to detect destructive commands:
 * - DROP TABLE / COLUMN / CONSTRAINT (incl. multi-line statements and IF EXISTS)
 * - DROP INDEX / TYPE / FUNCTION / VIEW / SEQUENCE / SCHEMA (new migrations)
 * - TRUNCATE, DELETE without WHERE, RENAME, ALTER COLUMN TYPE, SET NOT NULL (new)
 *
 * New migrations (after ROLLBACK_GUARD_CUTOFF) also need idempotence guards
 * (IF NOT EXISTS / duplicate_object / DROP POLICY IF EXISTS) so a rollout can
 * be safely re-run after a partial failure, and a *guarded* rollback plan:
 * a bare `-- ROLLBACK:` marker with no plan text does not pass.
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

// Última migration presente na main 3177f9dc (2026-12-15). As regras de
// idempotência/rollback guardado abaixo são prospectivas: migrations já
// aplicadas são imutáveis e não podem ser reescritas para satisfazer o gate.
export const ROLLBACK_GUARD_CUTOFF = '20261211230000';

export function isNewMigration(migrationName: string): boolean {
  const stamp = migrationName.slice(0, 14);
  return /^\d{14}$/.test(stamp) && stamp > ROLLBACK_GUARD_CUTOFF;
}

// Destrutivo para migrations NOVAS. Inclui o que a varredura legada isentava
// (`DROP CONSTRAINT IF EXISTS` — derrubar FK/CHECK continua destrutivo mesmo
// idempotente) e comandos que a lista legada não cobria.
const DESTRUCTIVE_PATTERNS_NEW = [
  /\bDROP\s+TABLE\s+(?!IF\s+EXISTS\s+"_)/i,
  /\bALTER\s+TABLE\b[\s\S]*\bDROP\s+(COLUMN|CONSTRAINT)\b/i,
  /\bDROP\s+(INDEX|TYPE|FUNCTION|VIEW|SEQUENCE|SCHEMA)\b/i,
  /^\s*TRUNCATE\b/i,
  /\bRENAME\s+(TO|COLUMN)\b/i,
  /\bALTER\s+COLUMN\s+\S+\s+(SET\s+DATA\s+)?TYPE\b/i,
  /\bALTER\s+COLUMN\s+\S+\s+SET\s+NOT\s+NULL\b/i,
];

const IDEMPOTENCE_PATTERNS: Array<{ pattern: RegExp; hint: string }> = [
  { pattern: /\bCREATE\s+TABLE\s+(?!IF\s+NOT\s+EXISTS)/i, hint: 'CREATE TABLE sem IF NOT EXISTS' },
  { pattern: /\bCREATE\s+(UNIQUE\s+)?INDEX\s+(CONCURRENTLY\s+)?(?!IF\s+NOT\s+EXISTS)/i, hint: 'CREATE INDEX sem IF NOT EXISTS' },
  { pattern: /\bADD\s+COLUMN\s+(?!IF\s+NOT\s+EXISTS)/i, hint: 'ADD COLUMN sem IF NOT EXISTS' },
  { pattern: /\bCREATE\s+(EXTENSION|SCHEMA|SEQUENCE)\s+(?!IF\s+NOT\s+EXISTS)/i, hint: 'CREATE EXTENSION/SCHEMA/SEQUENCE sem IF NOT EXISTS' },
];

// Marker exigido pelo runbook docs/security/runbooks/MIGRATION_ROLLBACK.md (Passo 4):
// toda migration nova classificada como destrutiva deve nascer com um bloco
// `-- ROLLBACK:` comentado no próprio migration.sql. O gate automatizado exige o
// marcador; a aprovação formal (justificativa + snapshot + DBA) continua humana
// conforme docs/architecture/MIGRATION_SAFETY_POLICY.md seção 3.
const ROLLBACK_BLOCK_PATTERN = /^\s*--\s*ROLLBACK\s*:/im;

// Rollback *guardado*: o marcador precisa trazer o plano (texto na mesma linha
// e/ou nas linhas de comentário seguintes), não apenas existir. Um
// `-- ROLLBACK:` vazio é exatamente o falso sucesso que o runbook proíbe.
export function hasGuardedRollbackBlock(sqlContent: string): boolean {
  const lines = sqlContent.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*--\s*ROLLBACK\s*:\s*(.*)$/i);
    if (!m) continue;
    let plan = m[1].trim();
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j].match(/^\s*--\s?(.*)$/);
      if (!next) break;
      plan += ' ' + next[1].trim();
    }
    if (plan.replace(/\s+/g, ' ').trim().length >= 30) return true;
  }
  return false;
}

function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .split('\n')
    .map((line) => {
      // Remove comentário inline `-- ...` sem cortar `--` dentro de string:
      // `SELECT 1; -- DROP TABLE x` não é comando destrutivo.
      let inString = false;
      for (let i = 0; i < line.length - 1; i++) {
        if (line[i] === "'") {
          if (inString && line[i + 1] === "'") i++;
          else inString = !inString;
        } else if (!inString && line[i] === '-' && line[i + 1] === '-') {
          return line.slice(0, i);
        }
      }
      return line;
    })
    .join('\n');
}

function splitStatements(sql: string): string[] {
  // Varredura por statement (não por linha): `ALTER TABLE x\n DROP COLUMN y`
  // escapava da varredura legada linha-a-linha. Literais e corpos
  // dollar-quoted são neutralizados: 'DROP TABLE' dentro de string ou de
  // corpo de função não é comando executado pela migration (dynamic SQL via
  // EXECUTE é tratado à parte, sobre o SQL bruto).
  return stripSqlComments(sql)
    .replace(/\$([A-Za-z_]\w*)?\$[\s\S]*?\$\1\$/g, ' $$ $$ ')
    .replace(/'(?:[^']|'')*'/g, "''")
    .split(';')
    .map((st) => st.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

export interface SafetyCheckResult {
  migrationName: string;
  isHistorical: boolean;
  isNewMigration: boolean;
  hasRollbackBlock: boolean;
  hasGuardedRollbackBlock: boolean;
  destructiveQueries: string[];
  idempotenceViolations: string[];
  guardViolations: string[];
  passed: boolean;
}

export function auditMigrationSql(migrationName: string, sqlContent: string): SafetyCheckResult {
  const statements = splitStatements(sqlContent);
  const fresh = isNewMigration(migrationName);
  const patterns = fresh ? DESTRUCTIVE_PATTERNS_NEW : DESTRUCTIVE_PATTERNS;

  const destructiveQueries: string[] = [];
  for (const statement of statements) {
    if (/\bDROP\s+POLICY\b/i.test(statement)) continue;
    // DELETE sem WHERE em migration nova apaga a tabela inteira: destrutivo.
    const unguardedDelete =
      fresh && /\bDELETE\s+FROM\b/i.test(statement) && !/\bWHERE\b/i.test(statement);
    // UPDATE sem WHERE reescreve a tabela inteira: mesmo regime do DELETE.
    const unguardedUpdate =
      fresh && /^UPDATE\b/i.test(statement) && !/\bWHERE\b/i.test(statement);
    if (unguardedDelete || unguardedUpdate || patterns.some((pattern) => pattern.test(statement))) {
      destructiveQueries.push(statement.slice(0, 200));
    }
  }
  // Dynamic SQL não escapa pela neutralização de literais acima.
  if (
    fresh &&
    /\bEXECUTE\s+'[^']*\b(DROP\s+(TABLE|COLUMN|CONSTRAINT|INDEX|TYPE)|TRUNCATE)\b/i.test(sqlContent)
  ) {
    destructiveQueries.push('EXECUTE com comando destrutivo em dynamic SQL');
  }

  const idempotenceViolations: string[] = [];
  if (fresh) {
    const code = stripSqlComments(sqlContent);
    for (const { pattern, hint } of IDEMPOTENCE_PATTERNS) {
      if (pattern.test(code)) idempotenceViolations.push(hint);
    }
    // CREATE TYPE não aceita IF NOT EXISTS no Postgres: exige guarda
    // DO $$ ... EXCEPTION WHEN duplicate_object (ou checagem em pg_type).
    if (/\bCREATE\s+TYPE\b/i.test(code) && !/duplicate_object|pg_type/i.test(code)) {
      idempotenceViolations.push('CREATE TYPE sem guarda duplicate_object/pg_type');
    }
    // CREATE POLICY não é idempotente: exige DROP POLICY IF EXISTS da mesma
    // policy antes, para re-execução após falha parcial não travar o rollout.
    for (const m of code.matchAll(/\bCREATE\s+POLICY\s+"([^"]+)"/gi)) {
      const dropGuard = new RegExp(`DROP\\s+POLICY\\s+IF\\s+EXISTS\\s+"${m[1]}"`, 'i');
      if (!dropGuard.test(code)) {
        idempotenceViolations.push(`CREATE POLICY "${m[1]}" sem DROP POLICY IF EXISTS prévio`);
      }
    }
  }

  const guardViolations: string[] = [];
  if (fresh) {
    const code = stripSqlComments(sqlContent);
    const createdTables = new Set(
      [...code.matchAll(/\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?"([^"]+)"/gi)].map((m) => m[1]),
    );
    // Re-execução após falha parcial: objetos recriáveis precisam de OR REPLACE
    // ou DROP ... IF EXISTS prévio, senão o rollout trava na segunda tentativa.
    if (/\bCREATE\s+FUNCTION\b/i.test(code)) {
      guardViolations.push('CREATE FUNCTION sem OR REPLACE');
    }
    if (/\bCREATE\s+(MATERIALIZED\s+)?VIEW\b/i.test(code)) {
      guardViolations.push('CREATE VIEW sem OR REPLACE');
    }
    for (const m of code.matchAll(/\bCREATE\s+TRIGGER\s+"?([A-Za-z0-9_]+)"?/gi)) {
      const dropGuard = new RegExp(`DROP\\s+TRIGGER\\s+IF\\s+EXISTS\\s+"?${m[1]}"?`, 'i');
      if (!dropGuard.test(code)) {
        guardViolations.push(`CREATE TRIGGER ${m[1]} sem OR REPLACE/DROP TRIGGER IF EXISTS prévio`);
      }
    }
    if (/\bALTER\s+TYPE\b[\s\S]*?\bADD\s+VALUE\s+(?!IF\s+NOT\s+EXISTS)/i.test(code)) {
      guardViolations.push('ALTER TYPE ADD VALUE sem IF NOT EXISTS');
    }
    // Prisma executa a migration em transação: CONCURRENTLY falha no deploy.
    if (/\bCREATE\s+(UNIQUE\s+)?INDEX\s+CONCURRENTLY\b/i.test(code)) {
      guardViolations.push('CREATE INDEX CONCURRENTLY dentro de migration transacional do Prisma');
    }
    for (const statement of statements) {
      if (/^INSERT\s+INTO\b/i.test(statement) && !/\bON\s+CONFLICT\b|\bNOT\s+EXISTS\b/i.test(statement)) {
        guardViolations.push('INSERT INTO sem ON CONFLICT/NOT EXISTS (seed não idempotente)');
        break;
      }
    }
    // B-05 (checklist zero-downtime da Vera/Pietro): ADD COLUMN NOT NULL em
    // tabela existente trava/reescreve; padrão é nullable -> default ->
    // backfill em lote -> CHECK NOT VALID/VALIDATE. Tabela nova é isenta.
    for (const statement of statements) {
      const alter = statement.match(/^ALTER\s+TABLE\s+(?:ONLY\s+)?"([^"]+)"/i);
      if (
        alter &&
        !createdTables.has(alter[1]) &&
        /\bADD\s+COLUMN\b[\s\S]*\bNOT\s+NULL\b/i.test(statement)
      ) {
        guardViolations.push(
          `ADD COLUMN NOT NULL em "${alter[1]}" viola B-05 (usar nullable + backfill + CHECK NOT VALID)`,
        );
      }
      // Prisma já envolve a migration em transação: BEGIN/COMMIT/ROLLBACK
      // explícitos e VACUUM quebram ou encerram a transação do deploy.
      if (/^(BEGIN|COMMIT|ROLLBACK|VACUUM)\b/i.test(statement)) {
        guardViolations.push(
          `${statement.split(' ')[0].toUpperCase()} explícito dentro de migration transacional do Prisma`,
        );
      }
      if (/\b(CREATE|DROP)\s+DATABASE\b/i.test(statement)) {
        guardViolations.push('CREATE/DROP DATABASE dentro de migration de aplicação');
      }
    }
    // CREATE UNIQUE INDEX em tabela existente falha no rollout se houver
    // duplicados: exige pré-checagem/dedup documentado (-- DEDUP: <plano>)
    // ou tabela criada na mesma migration. 97 ocorrências históricas.
    const hasDedupPlan = /--\s*DEDUP:\s*\S.{19,}/i.test(sqlContent);
    for (const statement of statements) {
      const unique = statement.match(
        /^CREATE\s+UNIQUE\s+INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?"[^"]+"\s+ON\s+"([^"]+)"/i,
      );
      if (unique && !createdTables.has(unique[1]) && !hasDedupPlan) {
        guardViolations.push(
          `CREATE UNIQUE INDEX em "${unique[1]}" sem plano -- DEDUP: (duplicados quebram o rollout)`,
        );
      }
      // ADD PRIMARY KEY direto trava e valida a tabela inteira; padrão
      // zero-downtime é CREATE UNIQUE INDEX + ADD CONSTRAINT ... USING INDEX.
      if (/\bADD\s+(CONSTRAINT\s+"[^"]+"\s+)?PRIMARY\s+KEY\b/i.test(statement) &&
          !/\bUSING\s+INDEX\b/i.test(statement)) {
        guardViolations.push('ADD PRIMARY KEY sem USING INDEX (lock + validação integral)');
      }
      // Reversibilidade: remover default/identity muda escrita futura sem
      // rollback trivial; entra no regime de plano documentado.
      if (/\bALTER\s+COLUMN\s+"[^"]+"\s+DROP\s+(DEFAULT|IDENTITY)\b/i.test(statement) &&
          !hasGuardedRollbackBlock(sqlContent)) {
        guardViolations.push('DROP DEFAULT/IDENTITY sem plano -- ROLLBACK: guardado');
      }
    }
    // DROP POLICY era ignorado por completo: remover policy sem recriar a
    // mesma (padrão idempotente DROP IF EXISTS + CREATE) abre o isolamento
    // multi-tenant em silêncio. Sem recriação, exige rollback guardado.
    for (const m of code.matchAll(/\bDROP\s+POLICY\s+(?:IF\s+EXISTS\s+)?"([^"]+)"/gi)) {
      const recreated = new RegExp(`CREATE\\s+POLICY\\s+"${m[1]}"`, 'i').test(code);
      if (!recreated && !hasGuardedRollbackBlock(sqlContent)) {
        guardViolations.push(`DROP POLICY "${m[1]}" sem recriação nem rollback guardado`);
      }
    }
    for (const statement of statements) {
      // Desligar RLS / conceder tudo / trocar dono muda a fronteira de
      // segurança do rollout: só com plano documentado.
      if (
        (/\bDISABLE\s+ROW\s+LEVEL\s+SECURITY\b/i.test(statement) ||
          /^GRANT\s+ALL\b/i.test(statement) ||
          /\bOWNER\s+TO\b/i.test(statement)) &&
        !hasGuardedRollbackBlock(sqlContent)
      ) {
        guardViolations.push('DISABLE RLS / GRANT ALL / OWNER TO sem rollback guardado');
      }
      // FK inline em ADD COLUMN valida linhas existentes sob lock; padrão
      // é coluna + ADD CONSTRAINT ... NOT VALID + VALIDATE.
      const alter = statement.match(/^ALTER\s+TABLE\s+(?:ONLY\s+)?"([^"]+)"/i);
      if (
        alter &&
        !createdTables.has(alter[1]) &&
        /\bADD\s+COLUMN\b[\s\S]*\bREFERENCES\b/i.test(statement)
      ) {
        guardViolations.push(
          `ADD COLUMN com REFERENCES inline em "${alter[1]}" (usar FK NOT VALID + VALIDATE)`,
        );
      }
      // RESTART de sequence pode reusar IDs já emitidos (colisão de PK).
      if (/^ALTER\s+SEQUENCE\b[\s\S]*\bRESTART\b/i.test(statement) &&
          !hasGuardedRollbackBlock(sqlContent)) {
        guardViolations.push('ALTER SEQUENCE RESTART sem rollback guardado');
      }
    }
    // CREATE INDEX (não-concorrente, único caminho em migration transacional)
    // segura SHARE lock e bloqueia escrita na tabela existente durante o
    // build: exige aceite documentado (-- INDEX-LOCK: <motivo/janela>) ou
    // tabela criada na mesma migration.
    const hasIndexLockPlan = /--\s*INDEX-LOCK:\s*\S.{19,}/i.test(sqlContent);
    for (const statement of statements) {
      const idx = statement.match(
        /^CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?"[^"]+"\s+ON\s+"([^"]+)"/i,
      );
      if (idx && !createdTables.has(idx[1]) && !hasIndexLockPlan) {
        guardViolations.push(
          `CREATE INDEX em "${idx[1]}" sem aceite -- INDEX-LOCK: (build bloqueia escrita)`,
        );
      }
      // Tabela nova sem PRIMARY KEY quebra replicação lógica/CDC e o
      // contrato Prisma; PK depois exige o padrão USING INDEX.
      if (/^CREATE\s+TABLE\b/i.test(statement) && !/\bPRIMARY\s+KEY\b/i.test(statement)) {
        guardViolations.push('CREATE TABLE sem PRIMARY KEY');
      }
      // timestamp sem timezone grava hora ambígua entre ambientes (BRT/UTC);
      // padrão do projeto é timestamptz.
      if (/\btimestamp\s*(\(\d+\))?\s*(,|\)|NOT\s+NULL|DEFAULT|$)/i.test(statement) &&
          !/\bwith\s+time\s+zone\b/i.test(statement)) {
        guardViolations.push('coluna timestamp sem timezone (usar timestamptz)');
      }
    }
    // Default volátil em ADD COLUMN força rewrite da tabela existente
    // (fast-default do PG11+ só vale para constante/now()); padrão é
    // coluna nullable + backfill em lote + SET DEFAULT.
    // CTAS/SELECT INTO cria tabela sem PK/constraints copiando dados sob
    // lock. Backfill UPDATE com WHERE sem plano de lote trava a tabela
    // inteira numa transação só: exige -- BATCH: <estratégia>.
    const hasBatchPlan = /--\s*BATCH:\s*\S.{19,}/i.test(sqlContent);
    for (const statement of statements) {
      const alter = statement.match(/^ALTER\s+TABLE\s+(?:ONLY\s+)?"([^"]+)"/i);
      if (
        alter &&
        !createdTables.has(alter[1]) &&
        /\bADD\s+COLUMN\b[\s\S]*\bDEFAULT\s+(gen_random_uuid|random|nextval|uuid_generate_v4)\s*\(/i.test(statement)
      ) {
        guardViolations.push(
          `ADD COLUMN com DEFAULT volátil em "${alter[1]}" força rewrite (backfill em lote)`,
        );
      }
      if (/^CREATE\s+TABLE\b[\s\S]*\bAS\s+SELECT\b/i.test(statement) ||
          /^SELECT\b[\s\S]*\bINTO\s+(TEMP\s+)?TABLE\b/i.test(statement)) {
        guardViolations.push('CREATE TABLE AS / SELECT INTO sem PK/constraints em migration');
      }
      if (/^UPDATE\b/i.test(statement) && /\bWHERE\b/i.test(statement) && !hasBatchPlan) {
        guardViolations.push('backfill UPDATE sem plano -- BATCH: (lote/limite documentado)');
      }
    }
    // Migration nova vazia (só comentários) é erro de autoria/rollout.
    if (statements.length === 0) {
      guardViolations.push('migration.sql sem nenhum statement executável');
    }
    // ALTER TABLE em tabela existente sem lock_timeout pode esperar lock
    // indefinidamente e travar o rollout atrás de uma transação longa.
    const altersExisting = statements.some((statement) => {
      const alter = statement.match(/^ALTER\s+TABLE\s+(?:ONLY\s+)?"([^"]+)"/i);
      return alter !== null && !createdTables.has(alter[1]);
    });
    if (altersExisting && !/\block_timeout\b/i.test(code)) {
      guardViolations.push('ALTER TABLE em tabela existente sem SET LOCAL lock_timeout');
    }
    // ADD CONSTRAINT validando tabela existente trava escrita (zero-downtime
    // B-05): exige NOT VALID + VALIDATE CONSTRAINT. Tabela criada na mesma
    // migration está vazia e fica isenta.
    for (const m of code.matchAll(
      /\bALTER\s+TABLE\s+(?:ONLY\s+)?"([^"]+)"[\s\S]*?\bADD\s+CONSTRAINT\b([\s\S]*?)(?=;|$)/gi,
    )) {
      // USING INDEX reaproveita índice pré-construído (lock breve): isento.
      if (!createdTables.has(m[1]) && !/\bNOT\s+VALID\b/i.test(m[2]) && !/\bUSING\s+INDEX\b/i.test(m[2])) {
        guardViolations.push(
          `ADD CONSTRAINT em "${m[1]}" sem NOT VALID (validação trava a tabela; usar NOT VALID + VALIDATE CONSTRAINT)`,
        );
      }
    }
  }

  const isHistorical = FROZEN_HISTORICAL_DROPS.has(migrationName);
  const hasRollbackBlock = ROLLBACK_BLOCK_PATTERN.test(sqlContent);
  const guarded = hasGuardedRollbackBlock(sqlContent);
  const legacyPassed = destructiveQueries.length === 0 || isHistorical || hasRollbackBlock;
  // Migration nova: destrutivo só com rollback guardado (plano real, não só o
  // marcador) e nenhuma violação de idempotência.
  const passed = fresh
    ? (destructiveQueries.length === 0 || guarded) &&
      idempotenceViolations.length === 0 &&
      guardViolations.length === 0
    : legacyPassed;

  return {
    migrationName,
    isHistorical,
    isNewMigration: fresh,
    hasRollbackBlock,
    hasGuardedRollbackBlock: guarded,
    destructiveQueries,
    idempotenceViolations,
    guardViolations,
    passed,
  };
}

export function auditMigrations(migrationsDir: string): SafetyCheckResult[] {
  const results: SafetyCheckResult[] = [];
  const entries = readdirSync(migrationsDir);
  // Timestamp duplicado torna a ordem de aplicação ambígua entre ambientes.
  // Existem 5 colisões históricas congeladas; migration NOVA não pode colidir.
  const stampCounts = new Map<string, number>();
  for (const entry of entries) {
    const stamp = entry.slice(0, 14);
    if (/^\d{14}$/.test(stamp)) stampCounts.set(stamp, (stampCounts.get(stamp) ?? 0) + 1);
  }

  for (const entry of entries) {
    const fullPath = join(migrationsDir, entry);
    if (!statSync(fullPath).isDirectory()) continue;

    const sqlPath = join(fullPath, 'migration.sql');
    let sqlContent = '';
    try {
      sqlContent = readFileSync(sqlPath, 'utf-8');
    } catch {
      // Diretório de migration nova sem migration.sql era ignorado em silêncio:
      // o rollout declararia sucesso sem aplicar nada.
      if (isNewMigration(entry)) {
        results.push({
          migrationName: entry,
          isHistorical: false,
          isNewMigration: true,
          hasRollbackBlock: false,
          hasGuardedRollbackBlock: false,
          destructiveQueries: [],
          idempotenceViolations: [],
          guardViolations: ['diretório de migration sem migration.sql'],
          passed: false,
        });
      }
      continue;
    }
    const result = auditMigrationSql(entry, sqlContent);
    // Nome fora do padrão Prisma <14 dígitos>_<snake_case> quebra ordenação
    // e ferramentas de rollout; vale para migration nova.
    if (result.isNewMigration && !/^\d{14}_[a-z0-9_]+$/.test(entry)) {
      result.guardViolations.push('nome de migration fora do padrão <timestamp>_<snake_case>');
      result.passed = false;
    }
    if (result.isNewMigration && (stampCounts.get(entry.slice(0, 14)) ?? 0) > 1) {
      result.guardViolations.push(`timestamp ${entry.slice(0, 14)} duplicado com outra migration`);
      result.passed = false;
    }
    results.push(result);
  }

  return results;
}

export function runMigrationSafetyGate(): void {
  const migrationsDir = join(process.cwd(), 'prisma', 'migrations');
  console.log(`[MIGRATION-SAFETY] Auditing migrations in: ${migrationsDir}`);

  const results = auditMigrations(migrationsDir);
  const violations = results.filter((r) => !r.passed);

  console.log(`[MIGRATION-SAFETY] Scanned ${results.length} migrations.`);
  console.log(`[MIGRATION-SAFETY] Frozen historical migrations with accepted DROP: ${FROZEN_HISTORICAL_DROPS.size}`);

  if (violations.length > 0) {
    console.error('\n❌ [MIGRATION-SAFETY] UNAPPROVED DESTRUCTIVE MIGRATIONS DETECTED:');
    for (const v of violations) {
      console.error(`  - ${v.migrationName}:`);
      for (const q of v.destructiveQueries) {
        console.error(`      ${q}`);
      }
      for (const q of v.idempotenceViolations) {
        console.error(`      idempotence: ${q}`);
      }
      for (const q of v.guardViolations) {
        console.error(`      guard: ${q}`);
      }
      if (v.destructiveQueries.length > 0 && !v.hasGuardedRollbackBlock) {
        console.error('      -> missing guarded `-- ROLLBACK:` plan (marker + plan text, required by docs/security/runbooks/MIGRATION_ROLLBACK.md Passo 4)');
      }
    }
    console.error('\nPolicy violation: Destructive migrations require a `-- ROLLBACK:` block; non-destructive changes should follow the Expand -> Migrate -> Contract pattern.');
    console.error('See docs/architecture/MIGRATION_SAFETY_POLICY.md for details.\n');
    process.exit(1);
  }

  console.log('✅ [MIGRATION-SAFETY] All migrations comply with Non-Destructive Expand/Migrate/Contract policies.');
}

if (process.argv[1]?.endsWith('check-migration-safety.ts') || process.argv[1]?.endsWith('check-migration-safety.js')) {
  runMigrationSafetyGate();
}
