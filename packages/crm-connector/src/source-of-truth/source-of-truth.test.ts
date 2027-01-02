import { describe, expect, it } from 'vitest';
import {
  applyAuthorityToRecord,
  diffSourceOfTruthConfigs,
  planFieldSync,
  resolveAuthority,
  summarizeSourceOfTruth,
  validateSourceOfTruthConfig,
  type SourceOfTruthConfig,
} from './source-of-truth.js';

const config: SourceOfTruthConfig = {
  tenantId: 'tenant-1',
  connectionId: 'conn-1',
  entityAuthorities: { deal: 'crm', contact: 'birthub' },
  fieldAuthorities: { deal: { valor: 'birthub' } },
};

describe('resolveAuthority — quem manda (N16)', () => {
  it('sem regra nenhuma → bidirecional (padrão seguro, N12 decide)', () => {
    const r = resolveAuthority({ tenantId: 't', connectionId: 'c' }, 'deal', 'valor');
    expect(r.authority).toBe('bidirectional');
    expect(r.source).toBe('default');
  });

  it('entidade vence padrão e campo vence entidade', () => {
    expect(resolveAuthority(config, 'deal', 'etapa')).toEqual({
      authority: 'crm', source: 'entity', entityKind: 'deal', field: 'etapa',
    });
    expect(resolveAuthority(config, 'deal', 'valor').authority).toBe('birthub');
    expect(resolveAuthority(config, 'deal', 'valor').source).toBe('field');
    expect(resolveAuthority(config, 'contact').authority).toBe('birthub');
    expect(resolveAuthority({ ...config, defaultAuthority: 'crm' }, 'company').authority).toBe('crm');
  });

  it('configuração inválida falha fechado', () => {
    expect(() => validateSourceOfTruthConfig({ tenantId: '', connectionId: 'c' })).toThrow();
    expect(() =>
      validateSourceOfTruthConfig({ tenantId: 't', connectionId: 'c', entityAuthorities: { deal: 'ninguem' as never } }),
    ).toThrow();
    expect(() =>
      validateSourceOfTruthConfig({ tenantId: 't', connectionId: 'c', fieldAuthorities: { deal: { '': 'crm' } } }),
    ).toThrow();
  });
});

describe('planFieldSync — destino da mudança', () => {
  it('CRM manda: mudança do CRM propaga, edição no Birthub é bloqueada com aviso', () => {
    expect(planFieldSync(config, { entityKind: 'deal', field: 'etapa', origin: 'crm' }).action).toBe('propagate');
    const blocked = planFieldSync(config, { entityKind: 'deal', field: 'etapa', origin: 'birthub' });
    expect(blocked.action).toBe('block-local-edit');
    expect(blocked.reason).toContain('somente-leitura');
  });

  it('Birthub manda: edição local propaga, mudança do CRM vira drift sinalizado', () => {
    expect(planFieldSync(config, { entityKind: 'contact', field: 'telefone', origin: 'birthub' }).action).toBe('propagate');
    const ignored = planFieldSync(config, { entityKind: 'contact', field: 'telefone', origin: 'crm' });
    expect(ignored.action).toBe('ignore-remote-change');
    expect(ignored.reason).toContain('drift');
  });

  it('campo com dono próprio dentro de entidade do outro lado', () => {
    // deal é do CRM, mas valor é do Birthub.
    expect(planFieldSync(config, { entityKind: 'deal', field: 'valor', origin: 'birthub' }).action).toBe('propagate');
    expect(planFieldSync(config, { entityKind: 'deal', field: 'valor', origin: 'crm' }).action).toBe('ignore-remote-change');
  });

  it('bidirecional propaga dos dois lados (conflito é do N12)', () => {
    const open: SourceOfTruthConfig = { tenantId: 't', connectionId: 'c' };
    expect(planFieldSync(open, { entityKind: 'deal', field: 'valor', origin: 'birthub' }).action).toBe('propagate');
    expect(planFieldSync(open, { entityKind: 'deal', field: 'valor', origin: 'crm' }).action).toBe('propagate');
  });

  it('origem inválida é erro, nunca chute', () => {
    expect(() => planFieldSync(config, { entityKind: 'deal', field: 'valor', origin: 'planilha' as never })).toThrow();
  });
});

describe('applyAuthorityToRecord — registro inteiro', () => {
  const record = {
    tenantId: 'tenant-1',
    connectionId: 'conn-1',
    entityKind: 'deal',
    externalId: 'ext-42',
    localFields: { etapa: 'ganho', valor: 2000, titulo: 'Proposta A' },
    remoteFields: { etapa: 'negociacao', valor: 1000, titulo: 'Proposta A' },
  };

  it('campo fica com o valor de quem manda; divergência do outro lado é drift', () => {
    const r = applyAuthorityToRecord(config, record);
    expect(r.mergedFields.etapa).toBe('negociacao'); // deal: CRM manda
    expect(r.mergedFields.valor).toBe(2000); // deal.valor: Birthub manda
    expect(r.mergedFields.titulo).toBe('Proposta A');
    expect(r.driftFields).toEqual(['etapa', 'valor']);
    expect(r.pendingBidirectionalFields).toEqual([]);
    expect(r.appliedAuthorities).toEqual({ etapa: 'crm', valor: 'birthub', titulo: 'crm' });
  });

  it('bidirecional divergente não é decidido aqui: vai para o N12', () => {
    const r = applyAuthorityToRecord({ tenantId: 'tenant-1', connectionId: 'conn-1' }, record);
    expect(r.pendingBidirectionalFields).toEqual(['etapa', 'valor']);
    expect(r.mergedFields).toEqual({ titulo: 'Proposta A' });
    expect(r.driftFields).toEqual([]);
  });

  it('campo só existe no lado que não manda → drift e nada inventado', () => {
    const r = applyAuthorityToRecord(config, {
      ...record,
      localFields: { etapa: 'ganho', apelido: 'x' },
      remoteFields: { etapa: 'ganho' },
    });
    expect(r.mergedFields).toEqual({ etapa: 'ganho' });
    expect(r.driftFields).toEqual(['apelido']);
  });

  it('registro de outro tenant/conexão é erro (isolamento)', () => {
    expect(() => applyAuthorityToRecord(config, { ...record, tenantId: 'tenant-2' })).toThrow();
    expect(() => applyAuthorityToRecord(config, { ...record, connectionId: 'conn-2' })).toThrow();
  });
});

describe('diffSourceOfTruthConfigs — trocar quem manda', () => {
  it('sem mudança → sem reconciliação', () => {
    const d = diffSourceOfTruthConfigs(config, { ...config });
    expect(d.changes).toEqual([]);
    expect(d.requiresReconciliation).toBe(false);
  });

  it('troca de entidade e de campo é listada e exige reconciliação', () => {
    const after: SourceOfTruthConfig = {
      tenantId: 'tenant-1',
      connectionId: 'conn-1',
      entityAuthorities: { deal: 'birthub', contact: 'birthub' },
      fieldAuthorities: { deal: { valor: 'crm' } },
    };
    const d = diffSourceOfTruthConfigs(config, after);
    expect(d.requiresReconciliation).toBe(true);
    expect(d.changes).toContainEqual({ entityKind: 'deal', from: 'crm', to: 'birthub' });
    expect(d.changes).toContainEqual({ entityKind: 'deal', field: 'valor', from: 'birthub', to: 'crm' });
  });

  it('mudança do padrão aparece e diff entre conexões é erro', () => {
    const d = diffSourceOfTruthConfigs(
      { tenantId: 't', connectionId: 'c' },
      { tenantId: 't', connectionId: 'c', defaultAuthority: 'crm' },
    );
    expect(d.changes).toContainEqual({ entityKind: '*', from: 'bidirectional', to: 'crm' });
    expect(d.requiresReconciliation).toBe(true);
    expect(() => diffSourceOfTruthConfigs(config, { ...config, connectionId: 'outra' })).toThrow();
  });
});

describe('summarizeSourceOfTruth — tela de conexão', () => {
  it('resume em pt-BR quem manda onde', () => {
    const lines = summarizeSourceOfTruth(config);
    expect(lines[0]).toContain('os dois mandam');
    expect(lines).toContain('Entidade deal: CRM manda.');
    expect(lines).toContain('Entidade deal, campo valor: Birthub manda.');
  });
});
