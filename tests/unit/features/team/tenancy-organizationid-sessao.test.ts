/**
 * Tenancy (Agente 13): organizationId vem só da sessão autenticada.
 * Settings/Team tinham fallback para query/body — cliente sem organização na
 * sessão escolhia o tenant. Agora: payload é ignorado e sessão sem
 * organização falha fechado (400), sem chamar o use case.
 */
import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { SettingsController } from '@/features/settings/presentation/SettingsController';
import { TeamController } from '@/features/team/presentation/TeamController';

function buildApp(user: object | undefined) {
  const settingsUseCases = {
    getSettings: vi.fn().mockResolvedValue({ organizationId: 'org-sessao' }),
    updateSettings: vi.fn().mockResolvedValue({ organizationId: 'org-sessao' }),
  };
  const teamUseCases = {
    listMembers: vi.fn().mockResolvedValue([]),
    inviteMember: vi.fn().mockResolvedValue({ id: 'inv-1' }),
    updateMemberRole: vi.fn().mockResolvedValue({ id: 'm1' }),
    removeMember: vi.fn().mockResolvedValue(undefined),
  };
  const settings = new SettingsController(settingsUseCases as never);
  const team = new TeamController(teamUseCases as never);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (user) (req as never as { user: object }).user = user;
    next();
  });
  app.get('/settings', (req, res, next) => settings.getSettings(req, res, next));
  app.put('/settings', (req, res, next) => settings.updateSettings(req, res, next));
  app.get('/team', (req, res, next) => team.getMembers(req, res, next));
  app.post('/team/invite', (req, res, next) => team.inviteMember(req, res, next));
  app.put('/team/:memberId/role', (req, res, next) => team.updateRole(req, res, next));
  app.delete('/team/:memberId', (req, res, next) => team.removeMember(req, res, next));
  return { app, settingsUseCases, teamUseCases };
}

const ADMIN = { id: 'u1', organizationId: 'org-sessao', role: 'ADMIN' };

describe('organizationId do payload é ignorado quando há sessão', () => {
  it('settings GET/PUT usam org da sessão, não query/body', async () => {
    const { app, settingsUseCases } = buildApp(ADMIN);
    expect((await request(app).get('/settings?organizationId=org-alheia')).status).toBe(200);
    expect(settingsUseCases.getSettings).toHaveBeenCalledWith('org-sessao');
    const res = await request(app).put('/settings').send({ organizationId: 'org-alheia' });
    expect(res.status).toBe(200);
    expect(settingsUseCases.updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-sessao' }),
    );
  });

  it('team GET/invite/role/delete usam org da sessão, não query/body', async () => {
    const { app, teamUseCases } = buildApp(ADMIN);
    expect((await request(app).get('/team?organizationId=org-alheia')).status).toBe(200);
    expect(teamUseCases.listMembers).toHaveBeenCalledWith('org-sessao');
    const invite = await request(app)
      .post('/team/invite')
      .send({ email: 'a@b.com', role: 'SDR', organizationId: 'org-alheia' });
    expect(invite.status).toBe(201);
    expect(teamUseCases.inviteMember).toHaveBeenCalledWith(
      'org-sessao',
      'u1',
      'a@b.com',
      'SDR',
    );
    const role = await request(app)
      .put('/team/m1/role')
      .send({ role: 'CLOSER', organizationId: 'org-alheia' });
    expect(role.status).toBe(200);
    expect(teamUseCases.updateMemberRole).toHaveBeenCalledWith(
      'org-sessao',
      'm1',
      'CLOSER',
      expect.anything(),
    );
    expect((await request(app).delete('/team/m1?organizationId=org-alheia')).status).toBe(200);
    expect(teamUseCases.removeMember).toHaveBeenCalledWith('org-sessao', 'm1');
  });
});

describe('sessão sem organização falha fechado (400), mesmo com organizationId no payload', () => {
  it.each([
    ['GET', '/settings?organizationId=org-alheia', undefined],
    ['PUT', '/settings', { organizationId: 'org-alheia' }],
    ['GET', '/team?organizationId=org-alheia', undefined],
    ['POST', '/team/invite', { email: 'a@b.com', role: 'SDR', organizationId: 'org-alheia' }],
    ['PUT', '/team/m1/role', { role: 'CLOSER', organizationId: 'org-alheia' }],
    ['DELETE', '/team/m1?organizationId=org-alheia', undefined],
  ])('%s %s → 400 sem chamar use case', async (method, path, body) => {
    const { app, settingsUseCases, teamUseCases } = buildApp({ id: 'u1', role: 'ADMIN' });
    const req = request(app)[method.toLowerCase() as 'get'](path);
    const res = body ? await req.send(body) : await req;
    expect(res.status).toBe(400);
    for (const fn of [
      settingsUseCases.getSettings,
      settingsUseCases.updateSettings,
      teamUseCases.listMembers,
      teamUseCases.inviteMember,
      teamUseCases.updateMemberRole,
      teamUseCases.removeMember,
    ]) {
      expect(fn).not.toHaveBeenCalled();
    }
  });
});
