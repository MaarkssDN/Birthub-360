import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// 122 DANIEL — regressão da auditoria infra 2027-01-01: o Prometheus local
// scrapeava a porta 3000 (app é 3024 no Dockerfile/.env.example) e sem o
// header que /metrics exige, então o job nunca coletava e os alertas ficavam
// cegos. A stack de teste publicava Postgres/Redis fora de loopback com
// fallback de senha conhecido.
const prometheus = readFileSync('infrastructure/observability/prometheus.yml', 'utf8');
const testCompose = readFileSync('scripts/test-env/docker-compose.test.yml', 'utf8');
const opensource = readFileSync('docker-compose.opensource.yml', 'utf8');

describe('prometheus.yml — scrape do app local (122 DANIEL)', () => {
  it('alvos na porta real do app (3024), nunca 3000', () => {
    expect(prometheus).toContain('host.docker.internal:3024');
    expect(prometheus).toContain('app:3024');
    expect(prometheus).not.toContain(':3000');
  });

  it('manda o header de operador que /metrics exige (placeholder, sem segredo)', () => {
    expect(prometheus).toContain('http_headers:');
    expect(prometheus).toContain('x-platform-operator-token:');
    expect(prometheus).toContain('PLATFORM_OPERATOR_TOKEN local, fora do repo');
  });
});

describe('docker-compose.test.yml — stack de teste isolada (122 DANIEL)', () => {
  it('Postgres e Redis só em loopback', () => {
    expect(testCompose).toContain("'127.0.0.1:${BHT_PG_PORT");
    expect(testCompose).toContain("'127.0.0.1:${BHT_REDIS_PORT");
  });

  it('REDIS_PASSWORD obrigatória, sem fallback conhecido, imagem pinada', () => {
    expect(testCompose).toContain('${REDIS_PASSWORD:?');
    expect(testCompose).not.toContain('REDIS_PASSWORD:-');
    expect(testCompose).toContain('redis:7-alpine@sha256:');
  });
});

describe('docker-compose.opensource.yml — k6/zap contra a porta real (122 DANIEL)', () => {
  it('nenhum alvo host.docker.internal na porta 3000', () => {
    expect(opensource).not.toContain('host.docker.internal:3000');
    expect(opensource).toContain('host.docker.internal:3024');
  });
});
