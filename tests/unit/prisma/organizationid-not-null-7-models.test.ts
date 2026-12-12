import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Item 16 (Mapa da Plataforma, R12): organizationId NOT NULL nos 7 models +
// FK do titular em AgentMemory. Teste estático de schema/migration — a prova
// contra Postgres real (backfill + preflight abortando com órfão) é integração.
const MODELS = [
  'Prompt',
  'AgentMemory',
  'AILog',
  'AIPendingAction',
  'Setting',
  'Birthub360CallResult',
  'KnowledgeChunk',
];

const schema = readFileSync(join(process.cwd(), 'prisma/schema.prisma'), 'utf8');
const migration = readFileSync(
  join(
    process.cwd(),
    'prisma/migrations/20261211160000_organizationid_not_null_7_models/migration.sql',
  ),
  'utf8',
);

function modelBlock(name: string): string {
  const match = schema.match(new RegExp(`^model ${name} \\{[\\s\\S]*?^\\}`, 'm'));
  if (!match) throw new Error(`model ${name} não encontrado`);
  return match[0];
}

describe('item 16/R12 — organizationId obrigatório', () => {
  it.each(MODELS)('%s declara organizationId String obrigatório', (model) => {
    expect(modelBlock(model)).toMatch(/organizationId\s+String\n/);
    expect(modelBlock(model)).not.toMatch(/organizationId\s+String\?/);
  });

  it('AgentMemory tem FK estruturada para o contato titular', () => {
    expect(modelBlock('AgentMemory')).toMatch(
      /contact\s+Contact\? @relation\(fields: \[contactId\], references: \[id\], onDelete: SetNull\)/,
    );
    expect(migration).toContain('AgentMemory_contactId_fkey');
  });

  it('migration faz backfill derivável e aborta com NULL sem origem (nunca inventa org)', () => {
    expect(migration).toContain('RAISE EXCEPTION');
    expect(migration).toContain('never invent one');
    for (const model of MODELS) {
      expect(migration).toContain(`ALTER TABLE "${model}"`);
      expect(migration).toContain('SET NOT NULL');
    }
    // Backfills só por relação pai verificável
    expect(migration).toMatch(/UPDATE "AgentMemory"[\s\S]*FROM "Contact"/);
    expect(migration).toMatch(/UPDATE "Birthub360CallResult"[\s\S]*FROM "Lead"/);
    expect(migration).toMatch(/UPDATE "Setting"[\s\S]*FROM "user"/);
  });

  it('migration documenta rollback no formato do runbook', () => {
    expect(migration).toContain('-- ROLLBACK:');
  });
});
