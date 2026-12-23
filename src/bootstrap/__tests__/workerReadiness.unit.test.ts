import { describe, expect, it } from 'vitest';
import { workerReadinessStatus } from '../workerServer.js';

describe('workerReadinessStatus (FIX-SERVICOS-5)', () => {
  it('zero workers ativos = não pronto', () => {
    expect(workerReadinessStatus(0)).toBe('error');
  });
  it('ao menos um worker ativo = pronto', () => {
    expect(workerReadinessStatus(1)).toBe('ok');
    expect(workerReadinessStatus(12)).toBe('ok');
  });
});

import { resolveWorkerPort } from '../workerServer.js';

describe('resolveWorkerPort (FIX-SERVICOS-9)', () => {
  it('porta válida é respeitada', () => {
    expect(resolveWorkerPort('4010')).toBe(4010);
  });
  it('inválida/ausente/fora da faixa cai no default 3006', () => {
    expect(resolveWorkerPort(undefined)).toBe(3006);
    expect(resolveWorkerPort('abc')).toBe(3006);
    expect(resolveWorkerPort('0')).toBe(3006);
    expect(resolveWorkerPort('99999')).toBe(3006);
  });
});
