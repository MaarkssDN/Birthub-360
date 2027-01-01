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
    findFirst: vi.fn(),
    create: vi.fn(),
  },
};
vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: mockPrisma,
}));

vi.mock('../../../../src/shared/middlewares/requireRole.js', () => ({
  requireRole: () => (_req: any, _res: any, next: any) => next(),
}));

const { cadenceRoutes } = await import('../../../../src/features/cadence/cadence.routes.js');
const { errorHandler } = await import('../../../../src/shared/middlewares/errorHandler.js');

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

  it('deve carregar os mesmos playbooks via alias POST /api/cadence/playbooks/load-defaults', async () => {
    mockPrisma.cadenceSequence.findMany.mockResolvedValueOnce([]);
    mockPrisma.cadenceSequence.create.mockImplementation(({ data }) =>
      Promise.resolve({ id: `seq-${data.name}`, ...data }),
    );

    const app = buildApp();
    const res = await request(app).post('/api/cadence/playbooks/load-defaults').send({});

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.count).toBe(3);
    expect(mockPrisma.cadenceSequence.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: 'org-cadence-test', active: true, deletedAt: null },
      }),
    );
  });

  it('deve propagar falha inesperada de persistência como 500 (catch genérico legítimo)', async () => {
    mockPrisma.cadenceSequence.findMany.mockRejectedValueOnce(new Error('db indisponível'));

    const app = buildApp();
    app.use(errorHandler);
    const res = await request(app).post('/api/cadence/templates/seed-defaults').send({});

    expect(res.status).toBe(500);
    expect(mockPrisma.cadenceSequence.create).not.toHaveBeenCalled();
  });

  // FIX-CADENCIAS-12 — from-template montava a sequência à mão e descartava
  // description/stepTitle/fallbackTouchOrder: o inbound speed lead perdia o
  // desvio adaptativo (whatsapp esgotado pula voice → email) ao ser criado.
  it('from-template preserva description, stepTitle e fallbackTouchOrder do modelo', async () => {
    mockPrisma.cadenceSequence.findFirst.mockResolvedValueOnce(null);
    mockPrisma.cadenceSequence.create.mockImplementation(({ data }) =>
      Promise.resolve({ id: 'seq-inbound', ...data }),
    );

    const res = await request(buildApp())
      .post('/api/cadence/sequences/from-template/inbound-speed-lead-birthhub360')
      .send({});

    expect(res.status).toBe(201);
    const data = mockPrisma.cadenceSequence.create.mock.calls[0][0].data;
    const template = CADENCE_JOURNEY_TEMPLATES.find(
      (t) => t.id === 'inbound-speed-lead-birthhub360',
    );
    expect(data.description).toBe(template?.description);
    expect(data.touches[0].fallbackTouchOrder).toBe(3);
    expect(data.touches.map((t: any) => t.stepTitle)).toEqual(
      template?.touches.map((t) => t.stepTitle),
    );
  });

  // FIX-CADENCIAS-13 — from-template não era idempotente como o seed: cada
  // clique criava outra sequência ativa com o mesmo nome na organização.
  it('from-template devolve a sequência ativa existente sem criar duplicata', async () => {
    const template = CADENCE_JOURNEY_TEMPLATES.find(
      (t) => t.id === 'inbound-speed-lead-birthhub360',
    );
    mockPrisma.cadenceSequence.findFirst.mockResolvedValueOnce({
      id: 'seq-existente',
      name: template?.name,
    });

    const res = await request(buildApp())
      .post('/api/cadence/sequences/from-template/inbound-speed-lead-birthhub360')
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe('seq-existente');
    expect(mockPrisma.cadenceSequence.findFirst).toHaveBeenCalledWith({
      where: {
        organizationId: 'org-cadence-test',
        name: template?.name,
        active: true,
        deletedAt: null,
      },
    });
    expect(mockPrisma.cadenceSequence.create).not.toHaveBeenCalled();
  });

  it('from-template cria quando só existe cópia desativada/excluída (findFirst não acha ativa)', async () => {
    mockPrisma.cadenceSequence.findFirst.mockResolvedValueOnce(null);
    mockPrisma.cadenceSequence.create.mockImplementation(({ data }) =>
      Promise.resolve({ id: 'seq-nova', ...data }),
    );

    const res = await request(buildApp())
      .post('/api/cadence/sequences/from-template/inbound-speed-lead-birthhub360')
      .send({});

    expect(res.status).toBe(201);
    expect(res.body.data.id).toBe('seq-nova');
    expect(mockPrisma.cadenceSequence.create).toHaveBeenCalledTimes(1);
  });

  // FIX-CADENCIAS-15 — o schema da rota de criação não declarava
  // fallbackTouchOrder/stepTitle: o Zod descartava os dois em silêncio e a
  // sequência criada pela API nascia linear, sem o desvio adaptativo.
  it('POST /sequences preserva fallbackTouchOrder e stepTitle declarados', async () => {
    mockPrisma.cadenceSequence.create.mockImplementation(({ data }) =>
      Promise.resolve({ id: 'seq-manual', ...data }),
    );

    const res = await request(buildApp())
      .post('/api/cadence/sequences')
      .send({
        name: 'Manual adaptativa',
        touches: [
          {
            order: 1,
            channel: 'whatsapp',
            delayHoursFromPrevious: 0,
            templateRef: 'oi',
            stepTitle: 'Quebra-gelo',
            fallbackTouchOrder: 3,
          },
          { order: 2, channel: 'voice', delayHoursFromPrevious: 4, stepTitle: 'Ligação' },
          {
            order: 3,
            channel: 'email',
            delayHoursFromPrevious: 24,
            templateRef: 'resumo',
            stepTitle: 'E-mail de resgate',
          },
        ],
      });

    expect(res.status).toBe(201);
    const data = mockPrisma.cadenceSequence.create.mock.calls[0][0].data;
    expect(data.touches[0].fallbackTouchOrder).toBe(3);
    expect(data.touches.map((t: any) => t.stepTitle)).toEqual([
      'Quebra-gelo',
      'Ligação',
      'E-mail de resgate',
    ]);
  });

  it('POST /sequences rejeita fallback para toque anterior sem gravar', async () => {
    const res = await request(buildApp())
      .post('/api/cadence/sequences')
      .send({
        name: 'Manual inválida',
        touches: [
          { order: 1, channel: 'voice', delayHoursFromPrevious: 0 },
          { order: 2, channel: 'voice', delayHoursFromPrevious: 4, fallbackTouchOrder: 1 },
        ],
      });

    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(mockPrisma.cadenceSequence.create).not.toHaveBeenCalled();
  });
});
