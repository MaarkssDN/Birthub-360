/**
 * Fuzz Schemathesis (PR #567, ST101): NUL/surrogate/IDs malformados viram 400, nunca 500.
 */
import { Prisma } from '@prisma/client';
import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { CopilotoIaController } from '@/features/copiloto-ia/presentation/CopilotoIaController';
import { LeadController } from '@/features/crm/presentation/LeadController';
import { errorHandler } from '@/shared/middlewares/errorHandler';
import { sanitizeRequest } from '@/shared/middlewares/sanitizeRequest';

function app(mount: (a: express.Express) => void) {
  const a = express();
  a.use(express.json());
  a.use(sanitizeRequest);
  a.use((req, _res, next) => {
    (req as any).user = { id: 'u', organizationId: 'org', role: 'ADMIN' };
    next();
  });
  mount(a);
  a.use(errorHandler);
  return a;
}

describe('errorHandler — rede de segurança para recusa de dado pelo Postgres', () => {
  const boom = (err: unknown) => app((a) => a.get('/x', (_q, _s, next) => next(err)));

  it.each(['22021', '22P05', '22P02', '22008'])(
    'SQLSTATE %s (meta.code) → 400 sem vazar mensagem do banco',
    async (code) => {
      const err = new Prisma.PrismaClientKnownRequestError('tabela secreta.coluna x inválido', {
        code: 'P2010',
        clientVersion: 'test',
        meta: { code },
      });
      const res = await request(boom(err)).get('/x');
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).not.toContain('tabela secreta');
    },
  );

  it('SQLSTATE presente só na mensagem (UnknownRequestError) → 400', async () => {
    const err = new Prisma.PrismaClientUnknownRequestError('ERROR: invalid byte sequence (22021)', {
      clientVersion: 'test',
    });
    expect((await request(boom(err)).get('/x')).status).toBe(400);
  });

  it('erro de banco não relacionado a dado (ex.: P2002) mantém o mapeamento atual (409); outros → 500', async () => {
    const unique = new Prisma.PrismaClientKnownRequestError('dup', {
      code: 'P2002',
      clientVersion: 't',
    });
    expect((await request(boom(unique)).get('/x')).status).toBe(409);
    expect((await request(boom(new Error('falha qualquer'))).get('/x')).status).toBe(500);
  });
});

describe('sanitizeRequest ponta a ponta (JSON real)', () => {
  const ok = app((a) => a.post('/echo', (req, res) => void res.json({ ok: true, body: req.body })));

  it('NUL em chave e valor JSON → 400 VALIDATION_ERROR; texto normal → 200', async () => {
    const k = await request(ok)
      .post('/echo')
      .set('Content-Type', 'application/json')
      .send('{"a\\u0000b":1}');
    expect(k.status).toBe(400);
    const v = await request(ok)
      .post('/echo')
      .set('Content-Type', 'application/json')
      .send('{"a":"x\\u0000"}');
    expect(v.status).toBe(400);
    const sur = await request(ok)
      .post('/echo')
      .set('Content-Type', 'application/json')
      .send('{"a":"\\ud800"}');
    expect(sur.status).toBe(400);
    expect((await request(ok).post('/echo').send({ a: 'João 😀' })).status).toBe(200);
  });

  it('?action=%00 na query → 400', async () => {
    const q = app((a) => a.get('/logs', (_r, res) => void res.json({ ok: true })));
    expect((await request(q).get('/logs?action=%00')).status).toBe(400);
    expect((await request(q).get('/logs?action=login')).status).toBe(200);
  });
});

describe('POST /leads/batch-update — leadIds malformados', () => {
  const batchUpdateLeads = vi.fn().mockResolvedValue({ updated: 1, statusChangedLeads: [] });
  const ctrl = new LeadController({ batchUpdateLeads } as any);
  const a = app((x) => x.post('/batch-update', ctrl.batchUpdate));

  it.each([[[['a']]], [[{ id: 'x' }]], [[1]], [['']], [[null]]])(
    'leadIds %j → 400 sem chegar ao use case',
    async (leadIds) => {
      batchUpdateLeads.mockClear();
      const res = await request(a)
        .post('/batch-update')
        .send({ leadIds, updates: { status: 'x' } });
      expect(res.status).toBe(400);
      expect(batchUpdateLeads).not.toHaveBeenCalled();
    },
  );

  it('caminho feliz: ids string → 200', async () => {
    const res = await request(a)
      .post('/batch-update')
      .send({ leadIds: ['l1', 'l2'], updates: { tags: ['t'] } });
    expect(res.status).toBe(200);
    expect(batchUpdateLeads).toHaveBeenCalledTimes(1);
  });
});

describe('POST /conversations/:id/transcript-segments — itens inválidos', () => {
  const add = vi.fn().mockResolvedValue([{ id: 's1' }]);
  const ctrl = new CopilotoIaController({ addTranscriptSegments: add } as any, {} as any);
  const a = app((x) =>
    x.post('/conversations/:id/transcript-segments', ctrl.addTranscriptSegments),
  );

  it.each([[[null]], [['texto']], [[[1]]], [[42]]])('segments %j → 400', async (segments) => {
    add.mockClear();
    const res = await request(a).post('/conversations/c1/transcript-segments').send({ segments });
    expect(res.status).toBe(400);
    expect(add).not.toHaveBeenCalled();
  });

  it('caminho feliz: segmento válido → 201', async () => {
    const res = await request(a)
      .post('/conversations/c1/transcript-segments')
      .send({ segments: [{ startMs: 0, endMs: 10, text: 'olá', speakerLabel: 'A' }] });
    expect(res.status).toBe(201);
  });
});
