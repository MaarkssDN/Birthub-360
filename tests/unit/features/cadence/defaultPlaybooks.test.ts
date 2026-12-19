import { readFileSync } from 'node:fs';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  DEFAULT_PLAYBOOK_TEMPLATES,
  CADENCE_JOURNEY_TEMPLATES,
} from '../../../../src/features/cadence/domain/cadenceTemplates.js';

const mockPrisma = {
  cadenceSequence: {
    findMany: vi.fn(),
    create: vi.fn(),
  },
};
// runInTransaction executa o callback com o próprio mock como client
// transacional — o rollback real é do Postgres; aqui provamos que leitura +
// criações acontecem dentro de uma única chamada de transação.
const mockRunInTransaction = vi.fn(async (fn: (tx: typeof mockPrisma) => Promise<unknown>) =>
  fn(mockPrisma),
);
vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: mockPrisma,
  runInTransaction: mockRunInTransaction,
}));

vi.mock('../../../../src/shared/middlewares/requireRole.js', () => ({
  requireRole: () => (_req: any, _res: any, next: any) => next(),
}));

const { cadenceRoutes } = await import('../../../../src/features/cadence/cadence.routes.js');

function buildApp(user = { id: 'usr-sdr-1', organizationId: 'org-cadence-test', role: 'ADMIN' }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).user = user;
    next();
  });
  app.use('/api/cadence', cadenceRoutes);
  // Espelha o handler global: AppError usa o próprio statusCode; erro não
  // tratado vira 500.
  app.use(
    (
      err: { statusCode?: number; message?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      res.status(err.statusCode ?? 500).json({ success: false, message: err.message });
    },
  );
  return app;
}

describe('Playbooks de Cadência Padrão', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('deve conter exatamente os 3 templates padrão solicitados', () => {
    expect(DEFAULT_PLAYBOOK_TEMPLATES).toHaveLength(3);

    const names = DEFAULT_PLAYBOOK_TEMPLATES.map((t) => t.name);
    expect(names).toContain('Outbound Frio Logística');
    expect(names).toContain('Reativação de Perdidos');
    expect(names).toContain('Passagem de Bastão SDR/Closer');
  });

  it('deve incluir os 3 templates em CADENCE_JOURNEY_TEMPLATES no topo', () => {
    expect(CADENCE_JOURNEY_TEMPLATES.slice(0, 3)).toEqual(DEFAULT_PLAYBOOK_TEMPLATES);
  });

  it('deve configurar canais multicanal (whatsapp, email, voice) no playbook Outbound Frio Logística', () => {
    const outbound = DEFAULT_PLAYBOOK_TEMPLATES.find(
      (t) => t.name === 'Outbound Frio Logística',
    );
    expect(outbound).toBeDefined();
    expect(outbound?.category).toBe('Outbound');
    const channels = outbound?.touches.map((t) => t.channel);
    expect(channels).toContain('whatsapp');
    expect(channels).toContain('email');
    expect(channels).toContain('voice');
  });

  it('deve configurar toques de resgate e reativação no playbook Reativação de Perdidos', () => {
    const reativacao = DEFAULT_PLAYBOOK_TEMPLATES.find(
      (t) => t.name === 'Reativação de Perdidos',
    );
    expect(reativacao).toBeDefined();
    expect(reativacao?.category).toBe('Reativação');
    expect(reativacao?.touches.length).toBeGreaterThanOrEqual(3);
  });

  it('deve configurar passagem de bastão com briefing e anti no-show em Passagem de Bastão SDR/Closer', () => {
    const passagem = DEFAULT_PLAYBOOK_TEMPLATES.find(
      (t) => t.name === 'Passagem de Bastão SDR/Closer',
    );
    expect(passagem).toBeDefined();
    expect(passagem?.category).toBe('Fechamento');
    const stepTitles = passagem?.touches.map((t) => t.stepTitle);
    expect(stepTitles?.some((title) => title.includes('Closer'))).toBe(true);
  });

  it('deve injetar os 3 playbooks no banco via POST /api/cadence/templates/seed-defaults', async () => {
    mockPrisma.cadenceSequence.findMany.mockResolvedValueOnce([]); // Nenhuma existente ainda
    mockPrisma.cadenceSequence.create.mockImplementation(({ data }) =>
      Promise.resolve({ id: `seq-${data.name}`, ...data }),
    );

    const app = buildApp();
    const res = await request(app).post('/api/cadence/templates/seed-defaults').send({});

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.count).toBe(3);
    expect(mockPrisma.cadenceSequence.create).toHaveBeenCalledTimes(3);
  });

  it('deve ser idempotente caso as sequências já existam na organização', async () => {
    mockPrisma.cadenceSequence.findMany.mockResolvedValueOnce([
      { name: 'Outbound Frio Logística' },
      { name: 'Reativação de Perdidos' },
      { name: 'Passagem de Bastão SDR/Closer' },
    ]);

    const app = buildApp();
    const res = await request(app).post('/api/cadence/templates/seed-defaults').send({});

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.count).toBe(0);
    expect(mockPrisma.cadenceSequence.create).not.toHaveBeenCalled();
  });

  it('deve injetar os 3 playbooks via POST /api/cadence/playbooks/load-defaults (mesmo handler)', async () => {
    mockPrisma.cadenceSequence.findMany.mockResolvedValueOnce([]);
    mockPrisma.cadenceSequence.create.mockImplementation(({ data }) =>
      Promise.resolve({ id: `seq-${data.name}`, ...data }),
    );

    const app = buildApp();
    const res = await request(app).post('/api/cadence/playbooks/load-defaults').send({});

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.count).toBe(3);
    expect(mockPrisma.cadenceSequence.create).toHaveBeenCalledTimes(3);
    // Leitura + criações numa única transação (atomicidade/rollback do lote).
    expect(mockRunInTransaction).toHaveBeenCalledTimes(1);
    expect(mockRunInTransaction).toHaveBeenCalledWith(expect.any(Function), {
      organizationId: 'org-cadence-test',
    });
  });

  it('deve ser idempotente em load-defaults caso as sequências já existam', async () => {
    mockPrisma.cadenceSequence.findMany.mockResolvedValueOnce([
      { name: 'Outbound Frio Logística' },
      { name: 'Reativação de Perdidos' },
      { name: 'Passagem de Bastão SDR/Closer' },
    ]);

    const app = buildApp();
    const res = await request(app).post('/api/cadence/playbooks/load-defaults').send({});

    expect(res.status).toBe(201);
    expect(res.body.count).toBe(0);
    expect(mockPrisma.cadenceSequence.create).not.toHaveBeenCalled();
  });

  it('não deve gravar fallbackTouchOrder undefined no Json touches', async () => {
    mockPrisma.cadenceSequence.findMany.mockResolvedValueOnce([]);
    mockPrisma.cadenceSequence.create.mockImplementation(({ data }) =>
      Promise.resolve({ id: `seq-${data.name}`, ...data }),
    );

    const app = buildApp();
    const res = await request(app).post('/api/cadence/templates/seed-defaults').send({});

    expect(res.status).toBe(201);
    for (const call of mockPrisma.cadenceSequence.create.mock.calls) {
      for (const touch of call[0].data.touches) {
        expect(touch).not.toHaveProperty('fallbackTouchOrder');
      }
    }
  });

  it('falha no meio do lote propaga erro sem sucesso parcial, dentro de uma única transação', async () => {
    mockPrisma.cadenceSequence.findMany.mockResolvedValueOnce([]);
    mockPrisma.cadenceSequence.create
      .mockResolvedValueOnce({ id: 'seq-1' })
      .mockRejectedValueOnce(new Error('falha de banco simulada'));

    const app = buildApp();
    const res = await request(app).post('/api/cadence/templates/seed-defaults').send({});

    // Erro sobe para o handler global (500) — nunca 201 parcial. O rollback
    // do 1º create é garantido pela transação única (Postgres), provada aqui
    // pela fronteira: uma só chamada de runInTransaction para o lote todo.
    expect(res.status).toBe(500);
    expect(mockRunInTransaction).toHaveBeenCalledTimes(1);
  });

  it('corrida perdida (P2002 do índice único parcial) repete uma vez e responde idempotente', async () => {
    // 1ª tentativa: leitura não vê existentes, create colide com o vencedor.
    mockPrisma.cadenceSequence.findMany.mockResolvedValueOnce([]);
    mockPrisma.cadenceSequence.create.mockRejectedValueOnce(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }),
    );
    // Repetição: os playbooks do vencedor já existem.
    mockPrisma.cadenceSequence.findMany.mockResolvedValueOnce([
      { name: 'Outbound Frio Logística' },
      { name: 'Reativação de Perdidos' },
      { name: 'Passagem de Bastão SDR/Closer' },
    ]);

    const app = buildApp();
    const res = await request(app).post('/api/cadence/templates/seed-defaults').send({});

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.count).toBe(0);
    expect(mockRunInTransaction).toHaveBeenCalledTimes(2);
  });

  it('recriar playbook padrão já ativo via from-template vira 409, nunca 500 (P2002)', async () => {
    mockPrisma.cadenceSequence.create.mockRejectedValueOnce(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }),
    );

    const app = buildApp();
    const res = await request(app)
      .post('/api/cadence/sequences/from-template/outbound-frio-logistica')
      .send({});

    expect(res.status).toBe(409);
    expect(res.body.message).toContain('Outbound Frio Logística');
  });

  it('criar sequência manual com nome de playbook padrão já ativo vira 409, nunca 500 (P2002)', async () => {
    mockPrisma.cadenceSequence.create.mockRejectedValueOnce(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }),
    );

    const app = buildApp();
    const res = await request(app)
      .post('/api/cadence/sequences')
      .send({
        name: 'Reativação de Perdidos',
        touches: [
          { order: 1, channel: 'email', delayHoursFromPrevious: 0, templateRef: 'Olá!' },
        ],
      });

    expect(res.status).toBe(409);
    expect(res.body.message).toContain('Reativação de Perdidos');
  });

  it('migration do índice único parcial lista exatamente os nomes de DEFAULT_PLAYBOOK_TEMPLATES', () => {
    // Ligação estática código ↔ migration: renomear um template padrão sem
    // migration nova quebra este teste em vez de deixar o índice defasado.
    const sql = readFileSync(
      'prisma/migrations/20261212210000_cadence_default_playbook_unique/migration.sql',
      'utf8',
    );
    const indexBlock = sql.slice(sql.lastIndexOf('CREATE UNIQUE INDEX'));
    const namesInIndex = [...indexBlock.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(new Set(namesInIndex)).toEqual(
      new Set(DEFAULT_PLAYBOOK_TEMPLATES.map((t) => t.name)),
    );
    // A guarda de duplicata usa a mesma lista de nomes.
    for (const template of DEFAULT_PLAYBOOK_TEMPLATES) {
      expect(sql.split(`'${template.name}'`).length - 1).toBeGreaterThanOrEqual(2);
    }
  });
});
