// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

/**
 * Contrato OpenAPI do progresso de onboarding (B2-17, Zara 21).
 * Garante que docs/openapi.yaml descreve os 4 endpoints reais
 * (src/features/onboarding/progress/onboardingProgress.routes.ts) com
 * schemas/erros fiéis ao código — regressão se alguém remover/alterar a doc.
 */

const spec = parse(
  readFileSync(new URL('../../../docs/openapi.yaml', import.meta.url), 'utf8'),
) as {
  tags: Array<{ name: string }>;
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, Schema> };
};

interface Operation {
  tags?: string[];
  parameters?: Array<{ name: string; in: string; required?: boolean }>;
  requestBody?: { content: Record<string, { schema: Schema }> };
  responses: Record<string, { content?: Record<string, { schema: Schema }> }>;
}

interface Schema {
  $ref?: string;
  type?: string;
  additionalProperties?: boolean;
  required?: string[];
  properties?: Record<string, Schema>;
  enum?: unknown[];
}

const progress = spec.paths['/onboarding/progress'];
const migrate = spec.paths['/onboarding/progress/migrate'];
const schemas = spec.components.schemas;

describe('OpenAPI — /onboarding/progress (B2-17)', () => {
  it('documenta GET/PUT/DELETE e POST /migrate com a tag própria', () => {
    expect(spec.tags.map((tag) => tag.name)).toContain('Onboarding Progress');
    expect(Object.keys(progress).sort()).toEqual(['delete', 'get', 'put']);
    expect(Object.keys(migrate)).toEqual(['post']);
    for (const operation of [...Object.values(progress), migrate.post]) {
      expect(operation.tags).toEqual(['Onboarding Progress']);
    }
  });

  it('respostas de sucesso usam o envelope { success, progress }', () => {
    for (const operation of [...Object.values(progress), migrate.post]) {
      const schema = operation.responses['200'].content?.['application/json'].schema;
      expect(schema?.$ref).toBe('#/components/schemas/OnboardingProgressEnvelope');
    }
    expect(schemas.OnboardingProgressEnvelope.required).toEqual(['success', 'progress']);
    expect(schemas.OnboardingProgressState.required).toEqual([
      'schemaVersion',
      'version',
      'updatedAt',
      'migratedAt',
      'flows',
    ]);
  });

  it('PUT exige baseVersion+flows e documenta 400/409/422/401/403', () => {
    const put = progress.put;
    expect(Object.keys(put.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '403',
      '409',
      '422',
    ]);
    const body = put.requestBody?.content['application/json'].schema;
    expect(body?.$ref).toBe('#/components/schemas/OnboardingProgressPutRequest');
    expect(schemas.OnboardingProgressPutRequest.required).toEqual(['baseVersion', 'flows']);
    expect(schemas.OnboardingProgressPutRequest.additionalProperties).toBe(false);
    const conflict = put.responses['409'].content?.['application/json'].schema;
    expect(conflict?.$ref).toBe('#/components/schemas/OnboardingProgressConflict');
    expect(schemas.OnboardingProgressConflict.properties?.current?.$ref).toBe(
      '#/components/schemas/OnboardingProgressState',
    );
  });

  it('migrate exige source localStorage-v1 e documenta 400/409/422/401/403', () => {
    const post = migrate.post;
    expect(Object.keys(post.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '403',
      '409',
      '422',
    ]);
    const body = post.requestBody?.content['application/json'].schema;
    expect(body?.$ref).toBe('#/components/schemas/OnboardingProgressMigrateRequest');
    expect(schemas.OnboardingProgressMigrateRequest.required).toEqual(['source', 'flows']);
    expect(schemas.OnboardingProgressMigrateRequest.properties?.source.enum).toEqual([
      'localStorage-v1',
    ]);
  });

  it('mutações aceitam X-Idempotency-Key opcional; GET não', () => {
    for (const operation of [progress.put, progress.delete, migrate.post]) {
      const header = operation.parameters?.find((p) => p.name === 'X-Idempotency-Key');
      expect(header).toMatchObject({ in: 'header', required: false });
    }
    expect(progress.get.parameters).toBeUndefined();
  });

  it('flows é estrito com os três fluxos obrigatórios', () => {
    expect(schemas.OnboardingProgressFlows.additionalProperties).toBe(false);
    expect(schemas.OnboardingProgressFlows.required).toEqual([
      'firstSteps',
      'checklist',
      'tour',
    ]);
  });
});
