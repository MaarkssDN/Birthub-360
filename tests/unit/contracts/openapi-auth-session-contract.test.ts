import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type SecurityRequirements = Record<string, string[]>[];

type Operation = {
  security?: SecurityRequirements;
  responses: Record<string, { content?: { 'application/json'?: { schema: unknown } } }>;
};

const spec = parse(readFileSync(resolve(process.cwd(), 'docs/openapi.yaml'), 'utf8')) as {
  openapi: string;
  security: SecurityRequirements;
  paths: Record<string, Record<string, Operation>>;
  components: {
    schemas: { AuthSessionResponse: { type: string; nullable?: boolean } };
  };
};

const optionalSession = [{}, { sessionCookie: [] }];
const responseSchema = (route: string, method: 'get' | 'post') =>
  spec.paths[route][method].responses['200'].content?.['application/json']?.schema;

describe('contrato de sessão Better Auth', () => {
  it('declara cookie opcional apenas nas duas operações de ciclo de sessão revisadas', () => {
    expect(spec.paths['/auth/get-session'].get.security).toEqual(optionalSession);
    expect(spec.paths['/auth/sign-out'].post.security).toEqual(optionalSession);

    expect(spec.security).toEqual([{ sessionCookie: [] }]);
    expect(spec.paths['/organization-modules'].get.security).toBeUndefined();
  });

  it('modela o retorno 200 nulo em uma alternativa exclusiva de get-session no OpenAPI 3.0', () => {
    const sessionRef = { $ref: '#/components/schemas/AuthSessionResponse' };

    expect(spec.openapi).toBe('3.0.3');
    expect(responseSchema('/auth/get-session', 'get')).toEqual({
      anyOf: [sessionRef, { type: 'object', nullable: true, enum: [null] }],
    });
    expect(spec.components.schemas.AuthSessionResponse).toMatchObject({
      type: 'object',
    });
    expect(spec.components.schemas.AuthSessionResponse.nullable).toBeUndefined();
    expect(responseSchema('/auth/sign-up/email', 'post')).toEqual(sessionRef);
    expect(responseSchema('/auth/sign-in/email', 'post')).toEqual(sessionRef);
  });

  it('retém o sucesso idempotente de sign-out', () => {
    expect(spec.paths['/auth/sign-out'].post.responses).toHaveProperty('200');
  });
});
