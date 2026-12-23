import { describe, expect, it } from 'vitest';
import { buildCsvExport, escapeCsvCell } from './csvExport.js';
import { redactOutboundPayloadForLog } from './redaction.js';
import { TenantEndpointRateLimiter } from './tenantRateLimit.js';

describe('CSV de exportação', () => {
  it('neutraliza fórmula (CSV injection) em texto, preserva número negativo', () => {
    expect(escapeCsvCell('=2+5')).toBe("'=2+5");
    expect(escapeCsvCell('+cmd')).toBe("'+cmd");
    expect(escapeCsvCell('-cmd')).toBe("'-cmd");
    expect(escapeCsvCell('@SUM(A1:A9)')).toBe("'@SUM(A1:A9)");
    expect(escapeCsvCell('\t=2+5')).toBe("'\t=2+5");
    expect(escapeCsvCell(-42)).toBe('-42');
    expect(escapeCsvCell(3.14)).toBe('3.14');
    expect(escapeCsvCell('Maria Silva')).toBe('Maria Silva');
    expect(() => escapeCsvCell(Number.NaN)).toThrow();
  });

  it('escapa aspas, delimitador e quebra de linha (RFC 4180)', () => {
    expect(escapeCsvCell('a"b')).toBe('"a""b"');
    expect(escapeCsvCell('a,b')).toBe('"a,b"');
    expect(escapeCsvCell('linha1\nlinha2')).toBe('"linha1\nlinha2"');
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(true)).toBe('true');
  });

  it('monta CSV com CRLF/BOM e recusa coluna duplicada/vazia e estouro de linhas', () => {
    const rows = [
      { nome: '=HYPERLINK("http://evil")', valor: 10 },
      { nome: 'Ana', valor: -3 },
    ];
    const csv = buildCsvExport(
      rows,
      [
        { header: 'nome', value: (r) => r.nome },
        { header: 'valor', value: (r) => r.valor },
      ],
      { bom: true },
    );
    expect(csv.startsWith('\uFEFFnome,valor\r\n')).toBe(true);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain('Ana,-3\r\n');
    expect(() => buildCsvExport(rows, [])).toThrow();
    expect(() =>
      buildCsvExport(rows, [
        { header: 'x', value: () => 1 },
        { header: 'x', value: () => 2 },
      ]),
    ).toThrow();
    expect(() => buildCsvExport(rows, [{ header: 'x', value: () => 1 }], { maxRows: 1 })).toThrow();
  });
});

describe('redação para log/DLQ', () => {
  it('mascara segredo em qualquer profundidade sem mutar o original', () => {
    const payload = {
      organizationId: 'org-a',
      data: { lead: { email: 'maria@exemplo.com', telefone: '+55 11 98765-4321' } },
      headers: { Authorization: 'Bearer abc', 'x-api-key': 'chave' },
      webhookSecret: 'segredo',
    };
    const redacted = redactOutboundPayloadForLog(payload) as typeof payload;
    expect(redacted.organizationId).toBe('org-a');
    expect(redacted.data.lead.email).toBe('m***@exemplo.com');
    expect(redacted.data.lead.telefone).toBe('***4321');
    expect(redacted.headers.Authorization).toBe('[redacted]');
    expect(redacted.headers['x-api-key']).toBe('[redacted]');
    expect(redacted.webhookSecret).toBe('[redacted]');
    expect(payload.webhookSecret).toBe('segredo');
  });

  it('trunca string longa, sobrevive a circular e mascara documento', () => {
    const payload: Record<string, unknown> = {
      cpf: '123.456.789-09',
      nota: 'x'.repeat(400),
    };
    payload.self = payload;
    const redacted = redactOutboundPayloadForLog(payload) as Record<string, unknown>;
    expect(redacted.cpf).toBe('***8909');
    expect(String(redacted.nota)).toContain('[truncated');
    expect(redacted.self).toBe('[circular]');
  });
});

describe('rate limit por tenant+endpoint', () => {
  const t0 = 1_767_000_000_000;

  it('burst até a capacidade, depois nega com retryAfter e recarrega no tempo', () => {
    const limiter = new TenantEndpointRateLimiter({ capacity: 3, refillPerSecond: 1 });
    const input = { organizationId: 'org-a', endpointId: 'ep-1', nowMs: t0 };
    expect(limiter.tryAcquire(input).allowed).toBe(true);
    expect(limiter.tryAcquire(input).allowed).toBe(true);
    expect(limiter.tryAcquire(input)).toMatchObject({ allowed: true, remaining: 0 });
    const denied = limiter.tryAcquire(input);
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterMs).toBe(1_000);
    expect(limiter.tryAcquire({ ...input, nowMs: t0 + 500 }).allowed).toBe(false);
    expect(limiter.tryAcquire({ ...input, nowMs: t0 + 1_000 }).allowed).toBe(true);
  });

  it('tenant/endpoint distintos têm baldes independentes (justiça entre tenants)', () => {
    const limiter = new TenantEndpointRateLimiter({ capacity: 1, refillPerSecond: 1 });
    expect(
      limiter.tryAcquire({ organizationId: 'org-a', endpointId: 'ep-1', nowMs: t0 }).allowed,
    ).toBe(true);
    expect(
      limiter.tryAcquire({ organizationId: 'org-a', endpointId: 'ep-1', nowMs: t0 }).allowed,
    ).toBe(false);
    expect(
      limiter.tryAcquire({ organizationId: 'org-b', endpointId: 'ep-1', nowMs: t0 }).allowed,
    ).toBe(true);
    expect(
      limiter.tryAcquire({ organizationId: 'org-a', endpointId: 'ep-2', nowMs: t0 }).allowed,
    ).toBe(true);
  });

  it('balde anônimo é recusado e prune remove balde recarregado', () => {
    const limiter = new TenantEndpointRateLimiter({ capacity: 2, refillPerSecond: 10 });
    expect(() =>
      limiter.tryAcquire({ organizationId: '', endpointId: 'ep-1', nowMs: t0 }),
    ).toThrow();
    limiter.tryAcquire({ organizationId: 'org-a', endpointId: 'ep-1', nowMs: t0 });
    expect(limiter.prune(t0)).toBe(0);
    expect(limiter.prune(t0 + 10_000)).toBe(1);
  });
});
