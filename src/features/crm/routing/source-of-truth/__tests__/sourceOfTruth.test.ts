import { describe, expect, it } from 'vitest';
import {
  assertWriteAllowed,
  decideWrite,
  resolveSourceOfTruth,
  SourceOfTruthViolationError,
  summarizeSourceOfTruth,
  type SourceOfTruthConfig,
} from '../sourceOfTruth.js';

const tenant = 'tenant-1';

describe('N16 — fonte-da-verdade configurável por entidade', () => {
  it('sem escolha do cliente, o CRM externo manda e o Birthub é espelho (padrão seguro)', () => {
    const resolved = resolveSourceOfTruth({ tenantId: tenant }, 'deal');
    expect(resolved.authority).toBe('external-crm');
    expect(resolved.origin).toBe('safe-default');
    expect(resolved.birthubCanWrite).toBe(false);
    expect(resolved.birthubIsMirror).toBe(true);
    expect(resolved.syncDirection).toBe('external-crm-to-birthub');
    expect(resolved.reason).toContain('padrão seguro');
  });

  it('escolha por entidade vence o padrão do tenant', () => {
    const config: SourceOfTruthConfig = {
      tenantId: tenant,
      defaultAuthority: 'external-crm',
      byEntity: { lead: 'birthub' },
    };
    const lead = resolveSourceOfTruth(config, 'lead');
    expect(lead.authority).toBe('birthub');
    expect(lead.origin).toBe('entity');
    expect(lead.birthubCanWrite).toBe(true);
    expect(lead.syncDirection).toBe('birthub-to-external-crm');

    const deal = resolveSourceOfTruth(config, 'deal');
    expect(deal.authority).toBe('external-crm');
    expect(deal.origin).toBe('tenant-default');
  });

  it('padrão do tenant birthub libera write-back onde não há escolha própria', () => {
    const resolved = resolveSourceOfTruth(
      { tenantId: tenant, defaultAuthority: 'birthub', byEntity: { deal: 'external-crm' } },
      'contact',
    );
    expect(resolved.authority).toBe('birthub');
    expect(resolved.origin).toBe('tenant-default');
  });

  it('autoridade aplica a escrita; espelho não', () => {
    const config: SourceOfTruthConfig = { tenantId: tenant, byEntity: { lead: 'birthub' } };
    const applied = decideWrite(config, {
      tenantId: tenant,
      entity: 'lead',
      actor: 'birthub',
      operation: 'update',
    });
    expect(applied.allowed).toBe(true);
    expect(applied.action).toBe('apply');

    const mirrored = decideWrite(config, {
      tenantId: tenant,
      entity: 'lead',
      actor: 'external-crm',
      operation: 'update',
    });
    expect(mirrored.allowed).toBe(false);
    expect(mirrored.action).toBe('suggest-only');
  });

  it('roteamento só sugere o dono quando o CRM externo manda em leads', () => {
    const decision = decideWrite(
      { tenantId: tenant },
      { tenantId: tenant, entity: 'lead', actor: 'birthub', operation: 'assign-owner' },
    );
    expect(decision.allowed).toBe(false);
    expect(decision.action).toBe('suggest-only');
    expect(decision.reason).toContain('roteamento pode sugerir o dono');
  });

  it('roteamento aplica o dono quando o Birthub manda em leads', () => {
    const decision = decideWrite(
      { tenantId: tenant, byEntity: { lead: 'birthub' } },
      { tenantId: tenant, entity: 'lead', actor: 'birthub', operation: 'assign-owner' },
    );
    expect(decision.allowed).toBe(true);
    expect(decision.action).toBe('apply');
  });

  it('criar fora da autoridade encaminha para nascer nela, sem duplicar', () => {
    const decision = decideWrite(
      { tenantId: tenant },
      { tenantId: tenant, entity: 'lead', actor: 'birthub', operation: 'create' },
    );
    expect(decision.allowed).toBe(false);
    expect(decision.action).toBe('forward-to-authority');
  });

  it('espelho nunca apaga registro da autoridade, nos dois sentidos', () => {
    const externalOwns = decideWrite(
      { tenantId: tenant },
      { tenantId: tenant, entity: 'deal', actor: 'birthub', operation: 'delete' },
    );
    expect(externalOwns.action).toBe('reject');

    const birthubOwns = decideWrite(
      { tenantId: tenant, byEntity: { deal: 'birthub' } },
      { tenantId: tenant, entity: 'deal', actor: 'external-crm', operation: 'delete' },
    );
    expect(birthubOwns.action).toBe('reject');

    const authorityDeletes = decideWrite(
      { tenantId: tenant },
      { tenantId: tenant, entity: 'deal', actor: 'external-crm', operation: 'delete' },
    );
    expect(authorityDeletes.action).toBe('apply');
  });

  it('mudança de etapa fora da autoridade é sugestão, não aplicação', () => {
    const decision = decideWrite(
      { tenantId: tenant },
      { tenantId: tenant, entity: 'deal', actor: 'birthub', operation: 'change-stage' },
    );
    expect(decision.action).toBe('suggest-only');
    expect(decision.reason).toContain('mudança de etapa');
  });

  it('assertWriteAllowed lança erro tipado com a decisão quando não pode aplicar', () => {
    expect(() =>
      assertWriteAllowed(
        { tenantId: tenant },
        { tenantId: tenant, entity: 'lead', actor: 'birthub', operation: 'assign-owner' },
      ),
    ).toThrow(SourceOfTruthViolationError);

    const ok = assertWriteAllowed(
      { tenantId: tenant, byEntity: { lead: 'birthub' } },
      { tenantId: tenant, entity: 'lead', actor: 'birthub', operation: 'assign-owner' },
    );
    expect(ok.allowed).toBe(true);
  });

  it('config de outro tenant não decide a escrita (isolamento)', () => {
    expect(() =>
      decideWrite(
        { tenantId: 'tenant-2' },
        { tenantId: tenant, entity: 'lead', actor: 'birthub', operation: 'update' },
      ),
    ).toThrow(/outro tenant/);
  });

  it('config inválida falha fechado: typo não inverte quem manda em silêncio', () => {
    expect(() => resolveSourceOfTruth({ tenantId: '  ' }, 'lead')).toThrow(/tenantId/);
    expect(() =>
      resolveSourceOfTruth(
        { tenantId: tenant, byEntity: { deals: 'birthub' } as never },
        'lead',
      ),
    ).toThrow(/Entidade desconhecida/);
    expect(() =>
      resolveSourceOfTruth(
        { tenantId: tenant, byEntity: { lead: 'crm' } as never },
        'lead',
      ),
    ).toThrow(/Autoridade inválida/);
    expect(() =>
      resolveSourceOfTruth({ tenantId: tenant, defaultAuthority: 'ambos' as never }, 'lead'),
    ).toThrow(/defaultAuthority inválida/);
  });

  it('resumo lista quem manda em quê e avisa cruzamento de autoridade', () => {
    const summary = summarizeSourceOfTruth({
      tenantId: tenant,
      byEntity: { lead: 'birthub', contact: 'birthub' },
    });
    expect(summary.birthubOwns).toEqual(['lead', 'contact']);
    expect(summary.externalCrmOwns).toEqual(['company', 'deal', 'activity']);
    expect(summary.entities).toHaveLength(5);
    expect(summary.warnings.some((w) => w.includes('conversão'))).toBe(true);
    expect(summary.warnings.some((w) => w.includes('contato↔empresa'))).toBe(true);
  });

  it('resumo sem nenhuma escolha avisa que está tudo no padrão seguro', () => {
    const summary = summarizeSourceOfTruth({ tenantId: tenant });
    expect(summary.birthubOwns).toEqual([]);
    expect(summary.warnings.some((w) => w.includes('padrão seguro'))).toBe(true);
  });
});
