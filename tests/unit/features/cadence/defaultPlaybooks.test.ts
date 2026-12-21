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

// Mock da transação com a semântica do advisory lock real: `tx.$executeRaw` com
// pg_advisory_xact_lock(chave) bloqueia até a transação anterior COM A MESMA CHAVE terminar
// (COMMIT/ROLLBACK libera); chaves diferentes (outra organização) não se bloqueiam.
// Limite declarado: isto prova a serialização do handler contra o contrato do lock, não o
// Postgres real — pg_advisory_xact_lock em banco de verdade é prova de integração/CI.
const lockKeysUsed: string[] = [];
const lockTails = new Map<string, Promise<void>>();
const mockRunInTransaction = vi.fn(
  async (fn: (tx: any) => Promise<any>, _opts?: { organizationId?: string }) => {
    let releaseLock: (() => void) | undefined;
    const tx = {
      cadenceSequence: mockPrisma.cadenceSequence,
      $executeRaw: async (_strings: TemplateStringsArray, key: string) => {
        lockKeysUsed.push(String(key));
        const previous = lockTails.get(String(key)) ?? Promise.resolve();
        let release!: () => void;
        const current = new Promise<void>((resolve) => {
          release = resolve;
        });
        const tail = previous.then(() => current);
        lockTails.set(String(key), tail);
        await previous;
        releaseLock = () => {
          release();
          if (lockTails.get(String(key)) === tail) lockTails.delete(String(key));
        };
        return 1;
      },
    };
    try {
      return await fn(tx);
    } finally {
      releaseLock?.();
    }
  },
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
  return app;
}

describe('Playbooks de Cadência Padrão', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    lockKeysUsed.length = 0;
    lockTails.clear();
  });

  // Store sintético em memória com a mesma semântica de leitura do handler
  // (organizationId + active + deletedAt null). O atraso no findMany alarga a janela da
  // corrida: sem o advisory lock, dois seeds leriam "não existe" ao mesmo tempo.
  function installStatefulStore(initial: any[] = []) {
    const rows: any[] = [...initial];
    mockPrisma.cadenceSequence.findMany.mockImplementation(async ({ where }: any) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return rows
        .filter(
          (r) =>
            r.organizationId === where.organizationId &&
            r.active === where.active &&
            r.deletedAt === where.deletedAt,
        )
        .map((r) => ({ name: r.name }));
    });
    mockPrisma.cadenceSequence.create.mockImplementation(async ({ data }: any) => {
      const row = { id: `seq-${rows.length + 1}`, active: true, deletedAt: null, ...data };
      rows.push(row);
      return row;
    });
    return rows;
  }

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

  it('dois seeds concorrentes na mesma organização não duplicam (advisory lock por org)', async () => {
    const rows = installStatefulStore();
    const app = buildApp();

    const [resA, resB] = await Promise.all([
      request(app).post('/api/cadence/templates/seed-defaults').send({}),
      request(app).post('/api/cadence/playbooks/load-defaults').send({}),
    ]);

    expect(resA.status).toBe(201);
    expect(resB.status).toBe(201);
    // Um seed cria os 3; o outro, serializado pelo lock, lê os já criados e cria 0.
    expect([resA.body.count, resB.body.count].sort()).toEqual([0, 3]);
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map((r) => r.name)).size).toBe(3);
    // Mesma organização => mesma chave de lock nas duas transações.
    expect(lockKeysUsed).toHaveLength(2);
    expect(lockKeysUsed[0]).toBe(lockKeysUsed[1]);
    expect(mockRunInTransaction).toHaveBeenCalledWith(expect.any(Function), {
      organizationId: 'org-cadence-test',
    });
  });

  it('seed após desativar um playbook padrão recria só o desativado', async () => {
    const rows = installStatefulStore(
      DEFAULT_PLAYBOOK_TEMPLATES.map((tpl, i) => ({
        id: `seq-old-${i}`,
        organizationId: 'org-cadence-test',
        name: tpl.name,
        // O primeiro foi desativado (active=false): fora da leitura de existentes do seed.
        active: i !== 0,
        deletedAt: null,
      })),
    );
    const app = buildApp();

    const res = await request(app).post('/api/cadence/templates/seed-defaults').send({});

    expect(res.status).toBe(201);
    expect(res.body.count).toBe(1);
    expect(res.body.data[0].name).toBe(DEFAULT_PLAYBOOK_TEMPLATES[0].name);
    const activeNames = rows.filter((r) => r.active).map((r) => r.name);
    expect(activeNames).toHaveLength(3);
    expect(new Set(activeNames).size).toBe(3);
  });

  it('seeds de organizações diferentes não se bloqueiam (chaves de lock distintas)', async () => {
    const rows = installStatefulStore();
    // Trava o primeiro create da org A até o teste liberar: se o lock fosse global,
    // o seed da org B ficaria preso atrás dele.
    let releaseOrgA!: () => void;
    const orgAGate = new Promise<void>((resolve) => {
      releaseOrgA = resolve;
    });
    let orgACreateStarted = false;
    const statefulCreate = mockPrisma.cadenceSequence.create.getMockImplementation()!;
    mockPrisma.cadenceSequence.create.mockImplementation(async (args: any) => {
      if (args.data.organizationId === 'org-a' && !orgACreateStarted) {
        orgACreateStarted = true;
        await orgAGate;
      }
      return statefulCreate(args);
    });

    const appA = buildApp({ id: 'usr-a', organizationId: 'org-a', role: 'ADMIN' });
    const appB = buildApp({ id: 'usr-b', organizationId: 'org-b', role: 'ADMIN' });

    // `.then` dispara a requisição no supertest sem aguardar a conclusão.
    const promiseA = request(appA)
      .post('/api/cadence/templates/seed-defaults')
      .send({})
      .then((res) => res);
    // Espera o seed da org A estar dentro da transação, segurando o lock dela.
    for (let i = 0; i < 100 && !orgACreateStarted; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(orgACreateStarted).toBe(true);

    const resB = await request(appB).post('/api/cadence/templates/seed-defaults').send({});
    expect(resB.status).toBe(201);
    expect(resB.body.count).toBe(3);

    releaseOrgA();
    const resA = await promiseA;
    expect(resA.status).toBe(201);
    expect(resA.body.count).toBe(3);
    expect(rows).toHaveLength(6);
    expect(lockKeysUsed).toHaveLength(2);
    expect(lockKeysUsed[0]).not.toBe(lockKeysUsed[1]);
  });
});
