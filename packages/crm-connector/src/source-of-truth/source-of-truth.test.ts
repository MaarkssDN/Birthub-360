import { describe, expect, it } from 'vitest';
import {
  decideSync,
  describeSourceOfTruth,
  resolveAuthority,
  validateSourceOfTruthConfig,
  type SourceOfTruthConfig,
} from './source-of-truth';

const base: SourceOfTruthConfig = { tenantId: 't1', connectionId: 'c1' };
const intent = (over: Partial<Parameters<typeof decideSync>[1]> = {}) => ({
  tenantId: 't1',
  connectionId: 'c1',
  entity: 'deal' as const,
  direction: 'inbound' as const,
  ...over,
});

describe('resolveAuthority — precedência', () => {
  it('sem configuração → fallback seguro: CRM externo manda', () => {
    expect(resolveAuthority(base, 'lead')).toEqual({ authority: 'crm', source: 'fallback' });
  });
  it('padrão do cliente vale para entidade sem configuração', () => {
    const cfg = { ...base, defaultAuthority: 'birthub' as const };
    expect(resolveAuthority(cfg, 'lead')).toEqual({ authority: 'birthub', source: 'default' });
  });
  it('entidade sobrescreve o padrão; campo sobrescreve a entidade', () => {
    const cfg: SourceOfTruthConfig = {
      ...base,
      defaultAuthority: 'crm',
      entities: { deal: { authority: 'birthub', fields: { stage: 'crm' } } },
    };
    expect(resolveAuthority(cfg, 'deal')).toEqual({ authority: 'birthub', source: 'entity' });
    expect(resolveAuthority(cfg, 'deal', 'stage')).toEqual({ authority: 'crm', source: 'field' });
    expect(resolveAuthority(cfg, 'deal', 'amount')).toEqual({
      authority: 'birthub',
      source: 'entity',
    });
  });
});

describe('decideSync — direção permitida', () => {
  it('CRM manda (fallback): entra, não sai — nada escrito no CRM do cliente', () => {
    expect(decideSync(base, intent()).fullyAllowed).toBe(true);
    const out = decideSync(base, intent({ direction: 'outbound' }));
    expect(out.allowed).toBe(false);
    expect(out.reason).toContain('barrado');
  });
  it('Birthub manda: sai, não entra', () => {
    const cfg = { ...base, entities: { deal: 'birthub' as const } };
    expect(decideSync(cfg, intent({ direction: 'outbound' })).fullyAllowed).toBe(true);
    expect(decideSync(cfg, intent()).allowed).toBe(false);
  });
  it('bidirecional: os dois sentidos fluem e divergência vai para o N12', () => {
    const cfg = { ...base, entities: { deal: 'bidirectional' as const } };
    expect(decideSync(cfg, intent()).fullyAllowed).toBe(true);
    const out = decideSync(cfg, intent({ direction: 'outbound' }));
    expect(out.fullyAllowed).toBe(true);
    expect(out.conflictsGoTo).toBe('sync-conflicts');
  });
  it('exceção por campo: fluxo parcial libera o resto e barra só o campo', () => {
    const cfg: SourceOfTruthConfig = {
      ...base,
      entities: { deal: { authority: 'birthub', fields: { stage: 'crm' } } },
    };
    const d = decideSync(
      cfg,
      intent({ direction: 'outbound', changedFields: ['amount', 'stage'] }),
    );
    expect(d.allowed).toBe(true);
    expect(d.fullyAllowed).toBe(false);
    expect(d.allowedFields).toEqual(['amount']);
    expect(d.blockedFields).toEqual([{ field: 'stage', authority: 'crm' }]);
  });
  it('todos os campos barrados → allowed=false mesmo com entidade liberada', () => {
    const cfg: SourceOfTruthConfig = {
      ...base,
      entities: { deal: { authority: 'bidirectional', fields: { stage: 'crm' } } },
    };
    const d = decideSync(cfg, intent({ direction: 'outbound', changedFields: ['stage'] }));
    expect(d.allowed).toBe(false);
    expect(d.blockedFields).toHaveLength(1);
  });
  it('campos duplicados/vazios são normalizados', () => {
    const d = decideSync(base, intent({ changedFields: ['title', 'title', ' '] }));
    expect(d.allowedFields).toEqual(['title']);
    expect(d.fullyAllowed).toBe(true);
  });
  it('outro tenant/conexão → erro (isolamento), entidade desconhecida → erro', () => {
    expect(() => decideSync(base, intent({ tenantId: 'outro' }))).toThrow(/isolamento/);
    expect(() => decideSync(base, intent({ connectionId: 'outra' }))).toThrow(/isolamento/);
    // @ts-expect-error entidade fora do contrato
    expect(() => decideSync(base, intent({ entity: 'ticket' }))).toThrow(/desconhecida/);
  });
});

describe('validateSourceOfTruthConfig', () => {
  it('configuração válida e vazia (só fallback) não gera erro', () => {
    expect(validateSourceOfTruthConfig(base)).toEqual([]);
    const cfg: SourceOfTruthConfig = {
      ...base,
      entities: { lead: 'crm', deal: { authority: 'birthub', fields: { stage: 'crm' } } },
    };
    expect(validateSourceOfTruthConfig(cfg).filter((i) => i.level === 'error')).toEqual([]);
  });
  it('tenant/conexão vazios, entidade e autoridade inválidas são erro', () => {
    const issues = validateSourceOfTruthConfig({
      tenantId: ' ',
      connectionId: '',
      // @ts-expect-error valores fora do contrato vindos de JSON do cliente
      entities: { ticket: 'crm', deal: 'ninguem' },
    });
    expect(issues.filter((i) => i.level === 'error').map((i) => i.code)).toEqual(
      expect.arrayContaining([
        'tenant-vazio',
        'conexao-vazia',
        'entidade-desconhecida',
        'autoridade-invalida',
      ]),
    );
  });
  it('bidirecional e exceção redundante geram aviso, não erro', () => {
    const issues = validateSourceOfTruthConfig({
      ...base,
      entities: {
        deal: 'bidirectional',
        lead: { authority: 'crm', fields: { email: 'crm' } },
      },
    });
    expect(issues.every((i) => i.level === 'warning')).toBe(true);
    expect(issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(['bidirecional-conflitos', 'excecao-redundante']),
    );
  });
});

describe('describeSourceOfTruth', () => {
  it('resume as 4 entidades em pt-BR com origem e exceções', () => {
    const lines = describeSourceOfTruth({
      ...base,
      defaultAuthority: 'crm',
      entities: { deal: { authority: 'birthub', fields: { stage: 'crm' } } },
    });
    expect(lines).toHaveLength(4);
    expect(lines.find((l) => l.startsWith('deal:'))).toContain('Birthub é a fonte da verdade');
    expect(lines.find((l) => l.startsWith('deal:'))).toContain('stage: crm');
    expect(lines.find((l) => l.startsWith('lead:'))).toContain('padrão do cliente');
  });
});
