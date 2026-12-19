import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Contrato estático do schema dedup 1b (Pietro 11): trava as decisões
// consolidadas Jade/Vera/Nilo/Dora para uma edição futura não desfazer em
// silêncio (FK Restrict do journal, FK composta journal×filhas, uniques com
// tenant, snapshot nullable, E.164 nullable não-unique com map:).
const schema = readFileSync(path.join(process.cwd(), 'prisma/schema.prisma'), 'utf8');

function modelBlock(name: string): string {
  const start = schema.indexOf(`model ${name} {`);
  expect(start, `model ${name} existe`).toBeGreaterThan(-1);
  const end = schema.indexOf('\n}\n', start);
  return schema.slice(start, end);
}

describe('schema dedup 1b', () => {
  it('Contact tem phoneE164Index/whatsappE164Index nullable, não-unique, índice composto com map:', () => {
    const contact = modelBlock('Contact');
    expect(contact).toContain('phoneE164Index      String?');
    expect(contact).toContain('whatsappE164Index   String?');
    expect(contact).toContain(
      '@@index([organizationId, phoneE164Index], map: "Contact_org_phone_e164_idx")',
    );
    expect(contact).toContain(
      '@@index([organizationId, whatsappE164Index], map: "Contact_org_whatsapp_e164_idx")',
    );
    expect(contact).not.toMatch(/@@unique\(\[[^\]]*E164Index/);
  });

  it('enums dedup com rótulos físicos iguais aos nomes (sem @map escondido)', () => {
    expect(schema).toContain('enum DedupEntityType {');
    expect(schema).toContain('enum DedupJournalStatus {');
    for (const v of ['CONTACT', 'LEAD', 'COMPANY']) expect(schema).toContain(`  ${v}\n`);
    for (const v of ['PLANNED', 'EXECUTING', 'EXECUTED', 'REVERTED', 'REVERT_CONFLICT', 'FAILED', 'EXPIRED']) {
      expect(schema).toContain(`  ${v}\n`);
    }
  });

  it('journal: FK org Restrict, unique idempotência com tenant, unique composta p/ filhas, snapshot nullable', () => {
    const journal = modelBlock('DedupMergeJournal');
    expect(journal).toContain('onDelete: Restrict');
    expect(journal).toContain('@@unique([organizationId, idempotencyKey]');
    expect(journal).toContain('@@unique([id, organizationId]');
    expect(journal).toContain('survivorBeforeEnc     String?');
    expect(journal).toContain('snapshotPurgedAt      DateTime?');
    expect(journal).toContain('revertExpiresAt       DateTime?');
    // survivor/duplicate sem FK (auditoria sobrevive a delete)
    expect(journal).not.toMatch(/survivor\s+Contact/);
    expect(journal).not.toMatch(/duplicate\s+Contact/);
  });

  it('filhas: FK composta (journalId, organizationId) Cascade', () => {
    for (const name of ['DedupMovedRelation', 'DedupExternalAlias']) {
      const block = modelBlock(name);
      expect(block).toContain(
        '@relation(fields: [journalId, organizationId], references: [id, organizationId], onDelete: Cascade)',
      );
    }
  });

  it('alias e ignore: uniques compostos com tenant', () => {
    expect(modelBlock('DedupExternalAlias')).toContain(
      '@@unique([organizationId, entityType, source, externalId]',
    );
    const ignore = modelBlock('DedupIgnore');
    expect(ignore).toContain('@@unique([organizationId, entityType, fingerprint]');
    expect(ignore).toContain('memberIds      String[]');
    expect(ignore).toContain('strongKeys     String[]');
  });

  it('sem DedupPlan persistido (preview stateless na 1b)', () => {
    expect(schema).not.toContain('model DedupPlan');
  });
});
