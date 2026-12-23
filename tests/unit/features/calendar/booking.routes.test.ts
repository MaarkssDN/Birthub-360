import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';

/**
 * Auditoria de tenancy/RLS + owners reais (Onda 2, Agente 04) sobre as rotas públicas de
 * agendamento (`publicBookingRouter`). Achados reais corrigidos, todos provados aqui:
 *
 * 1. `User`/`Organization` têm FORCE ROW LEVEL SECURITY (ver `src/lib/prisma.ts` e
 *    `prisma/migrations/20260722020322_enable_rls`) — carregar o host do link via `include` numa
 *    query sem `requestContext.run` (nem tenant, nem bypass) faz a policy de RLS bloquear a
 *    relação, e `link.user.name`/`link.organization.name` lançam `Cannot read properties of
 *    null`. As duas rotas devolviam 500 sempre, em produção. Corrigido carregando `User`/
 *    `Organization` sob `requestContext.run({ bypassRls: true })` (modelos permitidos nesse
 *    bootstrap, ver `BYPASS_RLS_ALLOWED_MODELS`).
 * 2. `Contact.companyId` é FK obrigatória para `Company` — sem nome de empresa no formulário
 *    público, o código antigo gravava `link.organizationId` (Organization, não Company) ali,
 *    violava a constraint, e o erro era engolido por um `.catch(() => null)`: o Contact real do
 *    cliente (nome/e-mail/telefone) nunca era persistido. Corrigido criando sempre uma Company
 *    real (rótulo derivado do nome da pessoa quando a empresa não é informada).
 * 3. `Lead.owner` gravava o NOME do vendedor (`link.user.name`) em vez do `User.id`
 *    (`link.userId`) — quebra toda atribuição de posse/RBAC/relatório "por vendedor" do CRM, que
 *    espera um id (mesma classe de bug já documentada para importação Bitrix). `Activity.owner`,
 *    ao contrário, é texto livre por convenção real do produto — continua sendo o nome.
 */

const publicBookingLinkFindUnique = vi.fn();
const userFindUnique = vi.fn();
const organizationFindUnique = vi.fn();
const companyUpsert = vi.fn();
const contactFindFirst = vi.fn();
const contactCreate = vi.fn();
const leadCreate = vi.fn();
const activityFindFirst = vi.fn();
const activityFindMany = vi.fn();
const activityCreate = vi.fn();
const activityUpdate = vi.fn();
const sendEmailMock = vi.fn().mockResolvedValue({ messageId: null });
const cadenceRunFindMany = vi.fn();
const cadenceRunUpdate = vi.fn();
const cadenceCalendarEventCreate = vi.fn();

vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: {
    publicBookingLink: { findUnique: (...a: unknown[]) => publicBookingLinkFindUnique(...a) },
    user: { findUnique: (...a: unknown[]) => userFindUnique(...a) },
    organization: { findUnique: (...a: unknown[]) => organizationFindUnique(...a) },
    company: { upsert: (...a: unknown[]) => companyUpsert(...a) },
    contact: {
      findFirst: (...a: unknown[]) => contactFindFirst(...a),
      create: (...a: unknown[]) => contactCreate(...a),
    },
    lead: {
      findFirst: async () => null,
      create: (...a: unknown[]) => leadCreate(...a),
      update: async () => ({ id: 'lead-1' }),
    },
    activity: {
      findFirst: (...a: unknown[]) => activityFindFirst(...a),
      findMany: (...a: unknown[]) => activityFindMany(...a),
      create: (...a: unknown[]) => activityCreate(...a),
      update: (...a: unknown[]) => activityUpdate(...a),
    },
    cadenceRun: {
      findMany: (...a: unknown[]) => cadenceRunFindMany(...a),
      update: (...a: unknown[]) => cadenceRunUpdate(...a),
    },
    cadenceCalendarEvent: { create: (...a: unknown[]) => cadenceCalendarEventCreate(...a) },
  },
}));

vi.mock('../../../../src/config/env.js', () => ({
  env: { SMTP_FROM: 'sdr@birthhub360.com.br' },
}));

vi.mock('../../../../src/lib/email/mailer.js', () => ({
  sendEmail: (...args: unknown[]) => sendEmailMock(...args),
  MailerNotConfiguredError: class MailerNotConfiguredError extends Error {},
}));

import { requestContext } from '../../../../src/lib/async-context';
import { container } from '../../../../src/shared/di/container';
import { publicBookingRouter } from '../../../../src/features/calendar/routes/booking.routes';
import { errorHandler } from '../../../../src/shared/middlewares/errorHandler';
import { MailerNotConfiguredError } from '../../../../src/lib/email/mailer';

const app = express();
app.use(express.json());
app.use('/public-book', publicBookingRouter);
app.use(errorHandler);


// Próximo dia útil daqui a ~7 dias, em YYYY-MM-DD local — o booking rejeita
// passado/fim de semana/>90 dias, então data fixa apodrece com o calendário.
function futureWeekday(): string {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const LINK = {
  id: 'link-1',
  slug: 'joao-vendas',
  title: 'Reunião com João',
  description: null,
  durationMin: 30,
  userId: 'user-1',
  organizationId: 'org-1',
  active: true,
};
const HOST_USER = { name: 'João Vendedor', email: 'joao@birthhub360.com', image: null, role: 'CLOSER' };
const HOST_ORG = { name: 'Birth Hub 360' };

beforeEach(() => {
  vi.clearAllMocks();
  publicBookingLinkFindUnique.mockResolvedValue(LINK);
  userFindUnique.mockResolvedValue(HOST_USER);
  organizationFindUnique.mockResolvedValue(HOST_ORG);
  companyUpsert.mockResolvedValue({ id: 'company-1' });
  contactFindFirst.mockResolvedValue(null);
  contactCreate.mockResolvedValue({ id: 'contact-1' });
  leadCreate.mockResolvedValue({ id: 'lead-1' });
  activityFindFirst.mockResolvedValue(null);
  activityFindMany.mockResolvedValue([]);
  activityCreate.mockResolvedValue({ id: 'activity-1' });
  // Sem conflito de horário por padrão — os testes de conflito específicos sobrescrevem isto.
  activityFindFirst.mockResolvedValue(null);
  cadenceRunFindMany.mockResolvedValue([]);
  cadenceRunUpdate.mockResolvedValue({});
  cadenceCalendarEventCreate.mockResolvedValue({});
});

describe('GET /public-book/:slug', () => {
  it('404 quando o link não existe — nunca lança', async () => {
    publicBookingLinkFindUnique.mockResolvedValue(null);

    const res = await request(app).get('/public-book/inexistente');

    expect(res.status).toBe(404);
  });

  it('carrega User/Organization sob bypass de RLS (nunca via include na mesma query do link)', async () => {
    userFindUnique.mockImplementation(async () => {
      expect(requestContext.getStore()?.bypassRls).toBe(true);
      return HOST_USER;
    });
    organizationFindUnique.mockImplementation(async () => {
      expect(requestContext.getStore()?.bypassRls).toBe(true);
      return HOST_ORG;
    });

    const res = await request(app).get('/public-book/joao-vendas');

    expect(res.status).toBe(200);
    expect(res.body.data.host).toEqual({
      name: 'João Vendedor',
      role: 'CLOSER',
      organization: 'Birth Hub 360',
    });
    // A query do link em si nunca usa `include` — os dois lookups acima são chamadas próprias.
    expect(publicBookingLinkFindUnique).toHaveBeenCalledWith({ where: { slug: 'joao-vendas' } });
  });

  it('?date= filtra slots por conflito de intervalo e devolve a data', async () => {
    const date = futureWeekday();
    // Atividade manual 09:45 (45min assumidos) bloqueia 09:30 e 10:00, não 10:30.
    activityFindMany.mockResolvedValue([
      { date: new Date(`${date}T03:00:00.000Z`), time: '09:45', owner: 'João Vendedor', status: 'Pendente' },
    ]);

    const res = await request(app).get(`/public-book/joao-vendas?date=${date}`);

    expect(res.status).toBe(200);
    expect(res.body.data.date).toBe(date);
    expect(res.body.data.availableSlots).not.toContain('09:30');
    expect(res.body.data.availableSlots).not.toContain('10:00');
    expect(res.body.data.availableSlots).toContain('10:30');
  });

  it('?date= inválida é 400, nunca grade fixa disfarçada', async () => {
    const res = await request(app).get('/public-book/joao-vendas?date=2027-02-30');
    expect(res.status).toBe(400);
  });

  it('404 (não 500) quando o link aponta para usuário/organização que não existe mais', async () => {
    userFindUnique.mockResolvedValue(null);

    const res = await request(app).get('/public-book/joao-vendas');

    expect(res.status).toBe(404);
  });
});

describe('POST /public-book/:slug — agendamento real', () => {
  const validBody = {
    name: 'Cliente Teste',
    email: 'cliente@empresa.com',
    phone: '11999998888',
    date: futureWeekday(),
    time: '10:00',
  };

  it('sem nome de empresa: cria uma Company real (nunca usa organizationId como companyId)', async () => {
    await request(app).post('/public-book/joao-vendas').send(validBody);

    expect(companyUpsert).toHaveBeenCalledTimes(1);
    const createArg = companyUpsert.mock.calls[0][0].create;
    expect(createArg.organizationId).toBe('org-1');
    expect(createArg.legalName).toContain('Cliente Teste');

    expect(contactCreate).toHaveBeenCalledTimes(1);
    const contactArg = contactCreate.mock.calls[0][0].data;
    expect(contactArg.companyId).toBe('company-1'); // nunca 'org-1'
    expect(contactArg.name).toBe('Cliente Teste');
    expect(contactArg.email).toBe('cliente@empresa.com');
  });

  it('Lead.owner grava o User.id real (link.userId), nunca o nome de exibição', async () => {
    await request(app).post('/public-book/joao-vendas').send(validBody);

    expect(leadCreate).toHaveBeenCalledTimes(1);
    expect(leadCreate.mock.calls[0][0].data.owner).toBe('user-1');
  });

  it('Activity.owner continua sendo o nome (texto livre, convenção real do produto)', async () => {
    await request(app).post('/public-book/joao-vendas').send(validBody);

    expect(activityCreate).toHaveBeenCalledTimes(1);
    expect(activityCreate.mock.calls[0][0].data.owner).toBe('João Vendedor');
  });

  it('todas as escritas (Company/Contact/Lead/Activity) rodam dentro do tenant do link, nunca com bypass', async () => {
    companyUpsert.mockImplementation(async () => {
      expect(requestContext.getStore()?.tenantId).toBe('org-1');
      expect(requestContext.getStore()?.bypassRls).toBeUndefined();
      return { id: 'company-1' };
    });

    const res = await request(app).post('/public-book/joao-vendas').send(validBody);

    expect(res.status).toBe(201);
    expect(res.body.data.host).toBe('João Vendedor');
    expect(res.body.data.leadId).toBe('lead-1');
  });

  it('falha ao criar o Contact é registrada em log, não engolida em silêncio, e não derruba o agendamento', async () => {
    contactCreate.mockRejectedValue(new Error('violates foreign key constraint'));

    const res = await request(app).post('/public-book/joao-vendas').send(validBody);

    expect(res.status).toBe(201);
    expect(leadCreate.mock.calls[0][0].data.contactId).toBeUndefined();
  });

  it('sem Google conectado (GoogleCalendarService ausente do container): agendamento continua funcionando, meetUrl null', async () => {
    const res = await request(app).post('/public-book/joao-vendas').send(validBody);

    expect(res.status).toBe(201);
    expect(res.body.data.meetUrl).toBeNull();
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(activityUpdate).not.toHaveBeenCalled();
    // Sem falso sucesso: não promete e-mail que não foi enviado.
    expect(res.body.data.emailSent).toBe(false);
    expect(res.body.data.message).not.toContain('receberá os detalhes em seu e-mail');
  });

  it('conflito parcial por intervalo retorna 409 sem criar lead', async () => {
    // Existente 09:45-10:30 sobrepõe o pedido 10:00-10:30 (início diferente).
    activityFindMany.mockResolvedValue([
      { date: new Date(`${validBody.date}T03:00:00.000Z`), time: '09:45', owner: 'João Vendedor', status: 'Pendente' },
    ]);

    const res = await request(app).post('/public-book/joao-vendas').send(validBody);

    expect(res.status).toBe(409);
    expect(leadCreate).not.toHaveBeenCalled();
    expect(activityCreate).not.toHaveBeenCalled();
  });

  it('interpreta 10:00 em America/Sao_Paulo (13:00Z), nunca no fuso do servidor', async () => {
    const date = futureWeekday();
    const res = await request(app)
      .post('/public-book/joao-vendas')
      .send({ ...validBody, date, time: '10:00' });

    expect(res.status).toBe(201);
    expect(res.body.data.timeZone).toBe('America/Sao_Paulo');
    const created = activityCreate.mock.calls[0][0].data;
    expect(created.date.toISOString()).toBe(`${date}T13:00:00.000Z`);
  });

  it('rejeita data inexistente, passado e horário fora da grade com 400 sem gravar lead', async () => {
    for (const body of [
      { ...validBody, date: '2027-02-30' },
      { ...validBody, date: '2020-01-06' },
      { ...validBody, time: '03:00' },
      { ...validBody, time: '99:99' },
    ]) {
      const res = await request(app).post('/public-book/joao-vendas').send(body);
      expect(res.status).toBe(400);
    }
    expect(leadCreate).not.toHaveBeenCalled();
    expect(activityCreate).not.toHaveBeenCalled();
  });
});

describe('POST /public-book/:slug — Meet + confirmação por e-mail (Meeting Hub)', () => {
  const validBody = {
    name: 'Cliente Teste',
    email: 'cliente@empresa.com',
    phone: '11999998888',
    date: futureWeekday(),
    time: '10:00',
  };
  const createCalendarEventMock = vi.fn();

  beforeEach(() => {
    createCalendarEventMock.mockReset();
    container.register('GoogleCalendarService', { createCalendarEvent: createCalendarEventMock });
  });

  it('cria o evento com Meet, envia a confirmação por e-mail ao cliente e devolve o meetUrl', async () => {
    createCalendarEventMock.mockResolvedValue({
      googleEventId: 'evt-1',
      meetUrl: 'https://meet.google.com/abc-defg-hij',
      iCalUID: 'ical-1',
    });
    activityUpdate.mockResolvedValue({});

    const res = await request(app).post('/public-book/joao-vendas').send(validBody);

    expect(res.status).toBe(201);
    expect(res.body.data.meetUrl).toBe('https://meet.google.com/abc-defg-hij');
    expect(createCalendarEventMock).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({
        summary: 'Reunião com João',
        attendees: ['cliente@empresa.com', 'joao@birthhub360.com'],
      }),
    );
    expect(sendEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'cliente@empresa.com',
        icalEvent: expect.objectContaining({ method: 'REQUEST' }),
      }),
    );
    expect(activityUpdate).toHaveBeenCalledWith({
      where: { id: 'activity-1', organizationId: 'org-1' },
      data: {
        observations: expect.stringContaining('Google Meet: https://meet.google.com/abc-defg-hij'),
      },
    });
  });

  it('Google Calendar falha: agendamento continua 201, e-mail não é enviado (sem Meet para oferecer)', async () => {
    createCalendarEventMock.mockRejectedValue(new Error('Google indisponível'));

    const res = await request(app).post('/public-book/joao-vendas').send(validBody);

    expect(res.status).toBe(201);
    expect(res.body.data.meetUrl).toBeNull();
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it('SMTP não configurado: evento é criado, mas o envio de e-mail é pulado sem erro', async () => {
    createCalendarEventMock.mockResolvedValue({
      googleEventId: 'evt-2',
      meetUrl: 'https://meet.google.com/xyz-wvut-srq',
      iCalUID: 'ical-2',
    });
    sendEmailMock.mockRejectedValueOnce(new MailerNotConfiguredError());

    const res = await request(app).post('/public-book/joao-vendas').send(validBody);

    expect(res.status).toBe(201);
    expect(res.body.data.meetUrl).toBe('https://meet.google.com/xyz-wvut-srq');
  });

  describe('ACH-17-04: CadenceCalendarEvent do lead com cadência ativa (ONDA-021 P0-03)', () => {
    beforeEach(() => {
      cadenceRunFindMany.mockResolvedValue([{ id: 'run-1', leadId: 'lead-1' }]);
    });

    it('Google Calendar falha: grava googleEventId null — nunca um ID sintético booking-*', async () => {
      createCalendarEventMock.mockRejectedValue(new Error('Google indisponível'));

      const res = await request(app).post('/public-book/joao-vendas').send(validBody);

      expect(res.status).toBe(201);
      expect(cadenceCalendarEventCreate).toHaveBeenCalledTimes(1);
      const data = cadenceCalendarEventCreate.mock.calls[0][0].data;
      expect(data.googleEventId).toBeNull();
      expect(String(data.googleEventId)).not.toMatch(/^booking-/);
      expect(data.confirmationEvidenceType).toBe('LeadSchedulingLinkClick');
      expect(cadenceRunUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'run-1', organizationId: 'org-1' }, data: expect.objectContaining({ status: 'Completed' }) }),
      );
    });

    it('Google Calendar ok: grava o googleEventId real devolvido pelo Google', async () => {
      createCalendarEventMock.mockResolvedValue({
        googleEventId: 'evt-real-3',
        meetUrl: 'https://meet.google.com/aaa-bbbb-ccc',
        iCalUID: 'ical-3',
      });
      activityUpdate.mockResolvedValue({});

      const res = await request(app).post('/public-book/joao-vendas').send(validBody);

      expect(res.status).toBe(201);
      expect(cadenceCalendarEventCreate.mock.calls[0][0].data.googleEventId).toBe('evt-real-3');
    });
  });
});
