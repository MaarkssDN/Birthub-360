import { describe, expect, it } from 'vitest';
import {
  applyHumanDecision,
  hashSnapshot,
  resolveSyncConflict,
  type SyncRecordSnapshot,
} from './sync-conflicts.js';

function snap(fields: SyncRecordSnapshot['fields'], extra: Partial<SyncRecordSnapshot> = {}): SyncRecordSnapshot {
  return {
    tenantId: 'tenant-1',
    connectionId: 'conn-1',
    entityKind: 'deal',
    externalId: 'ext-42',
    fields,
    ...extra,
  };
}

const base = snap({ titulo: 'Proposta A', valor: 1000, etapa: 'novo', telefone: '111' });

describe('resolveSyncConflict — regra Birthub × CRM (N12)', () => {
  it('sem mudança dos dois lados → no-change', () => {
    const r = resolveSyncConflict({ base, local: snap({ ...base.fields }), remote: snap({ ...base.fields }) });
    expect(r.outcome).toBe('no-change');
    expect(r.conflicts).toEqual([]);
  });

  it('só o CRM mudou → fast-forward-remote', () => {
    const r = resolveSyncConflict({ base, local: snap({ ...base.fields }), remote: snap({ ...base.fields, valor: 2000 }) });
    expect(r.outcome).toBe('fast-forward-remote');
    expect(r.mergedFields.valor).toBe(2000);
  });

  it('só o Birthub mudou → fast-forward-local', () => {
    const r = resolveSyncConflict({ base, local: snap({ ...base.fields, etapa: 'proposta' }), remote: snap({ ...base.fields }) });
    expect(r.outcome).toBe('fast-forward-local');
    expect(r.mergedFields.etapa).toBe('proposta');
  });

  it('campos diferentes editados dos dois lados → auto-merge sem conflito', () => {
    const r = resolveSyncConflict({
      base,
      local: snap({ ...base.fields, etapa: 'proposta' }),
      remote: snap({ ...base.fields, telefone: '222' }),
    });
    expect(r.outcome).toBe('auto-merged');
    expect(r.mergedFields).toEqual({ ...base.fields, etapa: 'proposta', telefone: '222' });
    expect(r.audit.autoMergedFields).toEqual(['etapa', 'telefone']);
  });

  it('mesmo campo, mesmo valor novo → convergência, sem conflito', () => {
    const r = resolveSyncConflict({
      base,
      local: snap({ ...base.fields, valor: 1500 }),
      remote: snap({ ...base.fields, valor: 1500 }),
    });
    expect(r.outcome).toBe('auto-merged');
    expect(r.mergedFields.valor).toBe(1500);
  });

  it('mesmo campo, valores diferentes, política padrão → quarentena e base preservada', () => {
    const r = resolveSyncConflict({
      base,
      local: snap({ ...base.fields, valor: 1500, etapa: 'proposta' }),
      remote: snap({ ...base.fields, valor: 2000 }),
    });
    expect(r.outcome).toBe('quarantined');
    expect(r.conflicts).toEqual([
      { field: 'valor', base: 1000, local: 1500, remote: 2000, reason: 'both-changed' },
    ]);
    // Nenhum lado sobrescreve o outro no campo em conflito; o resto mescla.
    expect(r.mergedFields.valor).toBe(1000);
    expect(r.mergedFields.etapa).toBe('proposta');
    expect(r.audit.quarantinedFields).toEqual(['valor']);
    expect(r.audit.decidedBy).toBeNull();
  });

  it('política crm-wins / birthub-wins configurada resolve e audita', () => {
    const input = {
      base,
      local: snap({ ...base.fields, valor: 1500 }),
      remote: snap({ ...base.fields, valor: 2000 }),
    };
    const crm = resolveSyncConflict({ ...input, policy: { strategy: 'crm-wins' } });
    expect(crm.outcome).toBe('resolved-by-policy');
    expect(crm.mergedFields.valor).toBe(2000);
    expect(crm.audit.decidedBy).toBe('policy');
    const hub = resolveSyncConflict({ ...input, policy: { strategy: 'birthub-wins' } });
    expect(hub.mergedFields.valor).toBe(1500);
  });

  it('estratégia por campo sobrescreve a geral', () => {
    const r = resolveSyncConflict({
      base,
      local: snap({ ...base.fields, telefone: '999', valor: 1500 }),
      remote: snap({ ...base.fields, telefone: '222', valor: 2000 }),
      policy: { strategy: 'manual', fieldStrategies: { telefone: 'crm-wins' } },
    });
    expect(r.outcome).toBe('quarantined'); // valor continua manual
    expect(r.mergedFields.telefone).toBe('222');
    expect(r.audit.policyResolvedFields).toEqual(['telefone']);
    expect(r.audit.quarantinedFields).toEqual(['valor']);
  });

  it('campo protegido nunca resolve automático, mesmo com crm-wins', () => {
    const r = resolveSyncConflict({
      base,
      local: snap({ ...base.fields, etapa: 'fechado' }),
      remote: snap({ ...base.fields, etapa: 'perdido' }),
      policy: { strategy: 'crm-wins', protectedFields: ['etapa'] },
    });
    expect(r.outcome).toBe('quarantined');
    expect(r.conflicts[0].reason).toBe('protected-field');
    expect(r.mergedFields.etapa).toBe('novo');
  });

  it('last-write-wins: edição claramente posterior vence; simultânea quarentena', () => {
    const policy = { strategy: 'last-write-wins' as const, clockSkewToleranceMs: 60_000 };
    const later = resolveSyncConflict({
      base,
      local: snap({ ...base.fields, valor: 1500 }, { updatedAt: '2027-01-02T10:10:00.000Z' }),
      remote: snap({ ...base.fields, valor: 2000 }, { updatedAt: '2027-01-02T10:00:00.000Z' }),
      policy,
    });
    expect(later.outcome).toBe('resolved-by-policy');
    expect(later.mergedFields.valor).toBe(1500);

    const simultaneous = resolveSyncConflict({
      base,
      local: snap({ ...base.fields, valor: 1500 }, { updatedAt: '2027-01-02T10:00:30.000Z' }),
      remote: snap({ ...base.fields, valor: 2000 }, { updatedAt: '2027-01-02T10:00:00.000Z' }),
      policy,
    });
    expect(simultaneous.outcome).toBe('quarantined');
    expect(simultaneous.conflicts[0].reason).toBe('simultaneous-edits');

    const noTimestamp = resolveSyncConflict({
      base,
      local: snap({ ...base.fields, valor: 1500 }),
      remote: snap({ ...base.fields, valor: 2000 }, { updatedAt: '2027-01-02T10:00:00.000Z' }),
      policy,
    });
    expect(noTimestamp.outcome).toBe('quarantined');
  });

  it('sem base comum e lados divergentes → quarentena (nunca sobrescreve em silêncio)', () => {
    const r = resolveSyncConflict({
      base: null,
      local: snap({ titulo: 'Local', valor: 1500 }),
      remote: snap({ titulo: 'Local', valor: 2000 }),
      policy: { strategy: 'crm-wins' },
    });
    expect(r.outcome).toBe('quarantined');
    expect(r.conflicts).toEqual([
      { field: 'valor', base: undefined, local: 1500, remote: 2000, reason: 'no-common-base' },
    ]);
    expect(r.mergedFields.valor).toBe(1500); // estado local intacto
  });

  it('exclusão × edição → quarentena sempre; exclusão sem edição do outro lado propaga', () => {
    const conflict = resolveSyncConflict({
      base,
      local: snap({ ...base.fields, valor: 1500 }),
      remote: snap({ ...base.fields }, { deleted: true }),
      policy: { strategy: 'crm-wins' },
    });
    expect(conflict.outcome).toBe('quarantined');
    expect(conflict.conflicts[0].reason).toBe('delete-vs-edit');

    const clean = resolveSyncConflict({
      base,
      local: snap({ ...base.fields }),
      remote: snap({ ...base.fields }, { deleted: true }),
    });
    expect(clean.outcome).toBe('fast-forward-remote');
  });

  it('registro de outro tenant/conexão → erro (isolamento)', () => {
    expect(() =>
      resolveSyncConflict({ base, local: snap({ ...base.fields }), remote: snap({ ...base.fields }, { tenantId: 'outro' }) }),
    ).toThrow(/mesmo registro\/tenant/);
  });

  it('auditoria: chave idempotente estável e sem valores/PII', () => {
    const input = {
      base,
      local: snap({ ...base.fields, valor: 1500 }),
      remote: snap({ ...base.fields, valor: 2000 }),
    };
    const a = resolveSyncConflict(input);
    const b = resolveSyncConflict(input);
    expect(a.audit.idempotencyKey).toBe(b.audit.idempotencyKey);
    expect(JSON.stringify(a.audit)).not.toContain('Proposta A');
    expect(a.audit.hashes.base).toBe(hashSnapshot(base));
  });

  it('remoção de campo de um lado só → auto-merge remove', () => {
    const { telefone: _omit, ...withoutPhone } = base.fields;
    const r = resolveSyncConflict({
      base,
      local: snap(withoutPhone),
      remote: snap({ ...base.fields, valor: 2000 }),
    });
    expect(r.outcome).toBe('auto-merged');
    expect('telefone' in r.mergedFields).toBe(false);
    expect(r.mergedFields.valor).toBe(2000);
  });
});

describe('applyHumanDecision', () => {
  const quarantined = resolveSyncConflict({
    base,
    local: snap({ ...base.fields, valor: 1500, etapa: 'proposta' }),
    remote: snap({ ...base.fields, valor: 2000, etapa: 'negociacao' }),
  });

  it('decisão completa aplica escolhas e registra ator/data', () => {
    const r = applyHumanDecision({
      resolution: quarantined,
      choices: { valor: 'remote', etapa: 'local' },
      actorId: 'user-7',
      decidedAt: '2027-01-02T12:00:00.000Z',
    });
    expect(r.outcome).toBe('resolved-by-human');
    expect(r.mergedFields.valor).toBe(2000);
    expect(r.mergedFields.etapa).toBe('proposta');
    expect(r.audit.decidedBy).toBe('human');
    expect(r.audit.decidedByActorId).toBe('user-7');
    expect(r.conflicts).toEqual([]);
  });

  it('valor mesclado manualmente é aceito', () => {
    const r = applyHumanDecision({
      resolution: quarantined,
      choices: { valor: { value: 1750 }, etapa: 'remote' },
      actorId: 'user-7',
      decidedAt: '2027-01-02T12:00:00.000Z',
    });
    expect(r.mergedFields.valor).toBe(1750);
  });

  it('decisão incompleta, campo estranho ou ator vazio → erro, nada aplicado', () => {
    expect(() =>
      applyHumanDecision({ resolution: quarantined, choices: { valor: 'local' }, actorId: 'u', decidedAt: '2027-01-02T12:00:00.000Z' }),
    ).toThrow(/incompleta/);
    expect(() =>
      applyHumanDecision({
        resolution: quarantined,
        choices: { valor: 'local', etapa: 'local', titulo: 'local' },
        actorId: 'u',
        decidedAt: '2027-01-02T12:00:00.000Z',
      }),
    ).toThrow(/fora de conflito/);
    expect(() =>
      applyHumanDecision({
        resolution: quarantined,
        choices: { valor: 'local', etapa: 'local' },
        actorId: ' ',
        decidedAt: '2027-01-02T12:00:00.000Z',
      }),
    ).toThrow(/actorId/);
  });
});
