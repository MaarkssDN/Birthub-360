// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

/**
 * Contrato: toda operação protegida (security efetivo != []) declara 401 e 403, porque
 * `authenticateToken` os emite antes de qualquer handler. Sem isso o Schemathesis acusa
 * ST103 (status não documentado) em centenas de operações.
 */
const spec = parse(readFileSync(new URL('../../../docs/openapi.yaml', import.meta.url), 'utf8'));
const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'];

const operations = Object.entries(spec.paths as Record<string, Record<string, any>>).flatMap(
  ([path, item]) =>
    METHODS.filter((m) => item[m]).map((m) => ({
      id: `${m.toUpperCase()} ${path}`,
      op: item[m] as { security?: unknown[]; responses: Record<string, any> },
    })),
);
const isProtected = (op: { security?: unknown[] }) =>
  (op.security ?? spec.security ?? []).length > 0;

describe('OpenAPI — respostas de autenticação/autorização', () => {
  it('componentes reutilizáveis usam o envelope ErrorResponse', () => {
    for (const name of ['Unauthorized', 'Forbidden', 'Conflict', 'ServiceUnavailable']) {
      const schema = spec.components.responses[name]?.content?.['application/json']?.schema;
      expect(schema?.$ref, name).toBe('#/components/schemas/ErrorResponse');
    }
  });

  it('toda operação protegida declara 401 e 403', () => {
    const faltando = operations
      .filter(({ op }) => isProtected(op))
      .filter(({ op }) => !('401' in op.responses) || !('403' in op.responses))
      .map(({ id }) => id);
    expect(faltando).toEqual([]);
  });

  it('401/403 referenciam o componente reutilizável (sem redefinição ad hoc)', () => {
    const divergentes = operations
      .filter(({ op }) => isProtected(op))
      .filter(({ op }) => {
        const r401 = op.responses['401']?.$ref;
        const r403 = op.responses['403']?.$ref;
        return (
          (r401 && r401 !== '#/components/responses/Unauthorized') ||
          (r403 && r403 !== '#/components/responses/Forbidden')
        );
      })
      .map(({ id }) => id);
    expect(divergentes).toEqual([]);
  });
});
