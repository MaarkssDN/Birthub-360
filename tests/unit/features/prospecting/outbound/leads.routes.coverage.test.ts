/**
 * Cobertura de linhas do PR #549 (SonarQube new-code): leads.routes.ts tinha só ~7%
 * de cobertura no "new code". Este arquivo monta o `leadsRouter` isolado (sem o
 * prospectRouter real, que é coberto em prospect.routes.coverage.test.ts) com o banco
 * mockado em server/db.js e os serviços de IA/CNPJ/evidência stubados, exercitando
 * todos os handlers de escrita/leitura do drawer de lead.
 *
 * Autenticação usa o fluxo real (cookie de sessão HMAC + attachUser +
 * requireTenantScope), mesmo padrão de tenantScope.test.ts/tasksAuthz.test.ts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { http, passthrough } from 'msw';
import { server } from '../../../../mocks/server';

const dbMocks = vi.hoisted(() => ({
  exec: vi.fn(),
  run: vi.fn(async () => {}),
}));
const logActivityMock = vi.hoisted(() => vi.fn(async () => {}));
const saveDatabaseMock = vi.hoisted(() => vi.fn());

vi.mock('@/features/prospecting/outbound/server/db.js', () => ({
  getDatabase: vi.fn(async () => ({ exec: dbMocks.exec, run: dbMocks.run })),
  saveDatabase: saveDatabaseMock,
  logActivity: logActivityMock,
  executeQuery: vi.fn(async () => ({ columns: [], values: [] })),
  getStats: vi.fn(async () => ({})),
  checkExplorerSqlSafety: vi.fn(() => ({ allowed: true })),
  toPgQuery: (sql: string) => sql,
}));

const aiMocks = vi.hoisted(() => ({
  generateCopiesWithEngine: vi.fn(),
  enrichLeadWithPublicNewsAndScripts: vi.fn(),
}));
vi.mock('@/features/prospecting/outbound/server/ai.js', () => ({
  generateCopiesWithEngine: (...args: unknown[]) => aiMocks.generateCopiesWithEngine(...args),
  enrichLeadWithPublicNewsAndScripts: (...args: unknown[]) =>
    aiMocks.enrichLeadWithPublicNewsAndScripts(...args),
}));

const cnpjMocks = vi.hoisted(() => ({
  resolveAndEnrichCnpjForLead: vi.fn(),
}));
vi.mock('@/features/prospecting/outbound/server/cnpj.js', () => ({
  resolveAndEnrichCnpjForLead: (...args: unknown[]) =>
    cnpjMocks.resolveAndEnrichCnpjForLead(...args),
}));

const evidenceMocks = vi.hoisted(() => ({
  getFieldEvidence: vi.fn(async () => []),
}));
vi.mock('@/features/prospecting/outbound/server/evidence.js', () => ({
  getFieldEvidence: (...args: unknown[]) => evidenceMocks.getFieldEvidence(...args),
  buildCnpjEvidence: vi.fn(() => []),
  buildDecisionMakerEvidence: vi.fn(() => []),
  saveFieldEvidence: vi.fn(async () => {}),
}));

const formatLeadMocks = vi.hoisted(() => ({
  validateChangedLeadFields: vi.fn(() => [] as string[]),
  upsertMessageWithVersioning: vi.fn(async () => ({ content: 'roteiro', skipped: false })),
}));
vi.mock('@/features/prospecting/outbound/server/utils/formatLead.js', () => ({
  validateChangedLeadFields: (...args: unknown[]) =>
    formatLeadMocks.validateChangedLeadFields(...args),
  upsertMessageWithVersioning: (...args: unknown[]) =>
    formatLeadMocks.upsertMessageWithVersioning(...args),
  formatLeadRow: vi.fn((lead: unknown) => lead),
}));

// prospectRouter é montado no fim do leadsRouter — mockado como router vazio para
// isolar este arquivo (a cobertura do POST /prospect fica em prospect.routes.*).
vi.mock('@/features/prospecting/outbound/server/routes/prospect.routes.js', async () => {
  const { Router } = await import('express');
  return { prospectRouter: Router() };
});

import { leadsRouter } from '@/features/prospecting/outbound/server/routes/leads.routes';
import {
  attachUser,
  createSessionToken,
  SESSION_COOKIE_NAME,
} from '@/features/prospecting/outbound/server/auth';

function rows(columns: string[], values: any[][]) {
  return [{ columns, values }];
}

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(attachUser);
  app.use('/api', leadsRouter);
  return app;
}

const COMPANY = 'empresa-a';
function cookie() {
  const token = createSessionToken({ id: 'u1', role: 'user', company: COMPANY });
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`;
}

/** Resposta padrão de `SELECT ... FROM leads WHERE id = ? AND company...` (lead existe). */
function leadExists(execImpl?: (sql: string) => any) {
  dbMocks.exec.mockImplementation(async (sql: any) => {
    const s = String(sql);
    if (execImpl) {
      const custom = execImpl(s);
      if (custom !== undefined) return custom;
    }
    if (s.includes('FROM leads')) return rows(['id'], [['lead-1']]);
    return rows(['id'], []);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  dbMocks.exec.mockResolvedValue(rows(['id'], []));
  dbMocks.run.mockResolvedValue(undefined);
  formatLeadMocks.validateChangedLeadFields.mockReturnValue([]);
  formatLeadMocks.upsertMessageWithVersioning.mockResolvedValue({ content: 'roteiro', skipped: false });
  evidenceMocks.getFieldEvidence.mockResolvedValue([]);
  aiMocks.generateCopiesWithEngine.mockResolvedValue({
    copies: { cold_call: 'liga', cold_email: 'email' },
    engineUsed: 'ollama',
    personalization_level: 'high',
  });
  aiMocks.enrichLeadWithPublicNewsAndScripts.mockResolvedValue({
    news_dossier: { items: [] },
    copies: { cold_call: 'liga', cold_email: 'email' },
    engineUsed: 'ollama',
    personalization_level: 'high',
  });
  cnpjMocks.resolveAndEnrichCnpjForLead.mockResolvedValue({ cnpj: '11222333000181' });
  server.use(http.all(/^http:\/\/127\.0\.0\.1:\d+\//, () => passthrough()));
});

describe('PUT /api/leads/:id/stage', () => {
  it('400 quando stage ausente', async () => {
    const res = await request(buildApp())
      .put('/api/leads/lead-1/stage')
      .set('Cookie', cookie())
      .send({});
    expect(res.status).toBe(400);
  });

  it('404 quando o lead não pertence à company da sessão', async () => {
    dbMocks.exec.mockResolvedValueOnce(rows(['stage'], []));
    const res = await request(buildApp())
      .put('/api/leads/lead-x/stage')
      .set('Cookie', cookie())
      .send({ stage: 'contatado' });
    expect(res.status).toBe(404);
    expect(dbMocks.run).not.toHaveBeenCalled();
  });

  it('200 atualiza stage, registra mudança e persiste', async () => {
    dbMocks.exec
      .mockResolvedValueOnce(rows(['stage'], [['prospecto']])) // SELECT stage anterior
      .mockResolvedValue(rows(['id'], [['lead-1']])); // fallback
    const res = await request(buildApp())
      .put('/api/leads/lead-1/stage')
      .set('Cookie', cookie())
      .send({ stage: 'contatado', userId: 'u1', lossReason: 'preço' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, stage: 'contatado', leadId: 'lead-1' });
    const updateCall = dbMocks.run.mock.calls.find(([sql]) =>
      String(sql).includes('UPDATE leads SET stage'),
    );
    expect(updateCall).toBeDefined();
    expect(String(updateCall![0])).toContain('loss_reason');
    expect(logActivityMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'stage_changed', toValue: 'contatado (motivo: preço)' }),
    );
    expect(saveDatabaseMock).toHaveBeenCalled();
  });

  it('200 com winReason usa o ramo win_reason', async () => {
    dbMocks.exec
      .mockResolvedValueOnce(rows(['stage'], [['negociacao']]))
      .mockResolvedValue(rows(['id'], []));
    const res = await request(buildApp())
      .put('/api/leads/lead-1/stage')
      .set('Cookie', cookie())
      .send({ stage: 'ganho', winReason: 'fechou contrato' });
    expect(res.status).toBe(200);
    const updateCall = dbMocks.run.mock.calls.find(([sql]) =>
      String(sql).includes('win_reason'),
    );
    expect(updateCall).toBeDefined();
    expect(logActivityMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ toValue: 'ganho (motivo: fechou contrato)' }),
    );
  });

  it('200 com lossReason+winReason usa o ramo combinado', async () => {
    dbMocks.exec
      .mockResolvedValueOnce(rows(['stage'], [['contatado']]))
      .mockResolvedValue(rows(['id'], []));
    const res = await request(buildApp())
      .put('/api/leads/lead-1/stage')
      .set('Cookie', cookie())
      .send({ stage: 'perdido', lossReason: 'orçamento', winReason: 'n/a' });
    expect(res.status).toBe(200);
    const updateCall = dbMocks.run.mock.calls.find(([sql]) =>
      String(sql).includes('loss_reason = ?') && String(sql).includes('win_reason = ?'),
    );
    expect(updateCall).toBeDefined();
  });

  it('200 sem mudança de stage não grava logActivity', async () => {
    dbMocks.exec
      .mockResolvedValueOnce(rows(['stage'], [['contatado']]))
      .mockResolvedValue(rows(['id'], []));
    const res = await request(buildApp())
      .put('/api/leads/lead-1/stage')
      .set('Cookie', cookie())
      .send({ stage: 'contatado' });
    expect(res.status).toBe(200);
    expect(logActivityMock).not.toHaveBeenCalled();
  });

  it('500 quando o banco lança', async () => {
    dbMocks.exec.mockRejectedValueOnce(new Error('db down'));
    const res = await request(buildApp())
      .put('/api/leads/lead-1/stage')
      .set('Cookie', cookie())
      .send({ stage: 'contatado' });
    expect(res.status).toBe(500);
  });
});

describe('PUT /api/leads/:id/tags', () => {
  it('400 quando tags não é array', async () => {
    const res = await request(buildApp())
      .put('/api/leads/lead-1/tags')
      .set('Cookie', cookie())
      .send({ tags: 'quente' });
    expect(res.status).toBe(400);
  });

  it('404 quando lead não existe no tenant', async () => {
    dbMocks.exec.mockResolvedValueOnce(rows(['tags'], []));
    const res = await request(buildApp())
      .put('/api/leads/lead-x/tags')
      .set('Cookie', cookie())
      .send({ tags: ['a'] });
    expect(res.status).toBe(404);
  });

  it('200 atualiza tags e registra mudança', async () => {
    dbMocks.exec
      .mockResolvedValueOnce(rows(['tags'], [['["velho"]']]))
      .mockResolvedValue(rows(['id'], []));
    const res = await request(buildApp())
      .put('/api/leads/lead-1/tags')
      .set('Cookie', cookie())
      .send({ tags: ['novo', 'quente'], userId: 'u1' });
    expect(res.status).toBe(200);
    expect(res.body.tags).toEqual(['novo', 'quente']);
    expect(logActivityMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'tags_changed' }),
    );
  });
});

describe('PUT /api/leads/:id (edição geral)', () => {
  it('404 quando lead não existe no tenant', async () => {
    dbMocks.exec.mockResolvedValueOnce(rows(['cnpj'], []));
    const res = await request(buildApp())
      .put('/api/leads/lead-x')
      .set('Cookie', cookie())
      .send({ stage: 'contatado' });
    expect(res.status).toBe(404);
  });

  it('400 quando validateChangedLeadFields retorna erros', async () => {
    dbMocks.exec.mockResolvedValueOnce(rows(['cnpj', 'phone', 'corporate_email', 'decision_maker_email'], [['', '', '', '']]));
    formatLeadMocks.validateChangedLeadFields.mockReturnValueOnce(['CNPJ inválido']);
    const res = await request(buildApp())
      .put('/api/leads/lead-1')
      .set('Cookie', cookie())
      .send({ cnpj: '123' });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('CNPJ inválido');
  });

  it('200 atualiza todos os campos presentes e registra mudança de stage', async () => {
    dbMocks.exec
      .mockResolvedValueOnce(rows(['cnpj', 'phone', 'corporate_email', 'decision_maker_email'], [['', '', '', '']]))
      .mockResolvedValueOnce(rows(['stage'], [['prospecto']])) // stage anterior
      .mockResolvedValue(rows(['id'], []));
    const res = await request(buildApp())
      .put('/api/leads/lead-1')
      .set('Cookie', cookie())
      .send({
        stage: 'negociacao',
        tags: ['vip'],
        decision_maker_name: 'Ana',
        decision_maker_title: 'CEO',
        decision_maker_email: 'ana@x.com',
        decision_maker_linkedin: 'https://linkedin.com/in/ana',
        cnpj: '11222333000181',
        phone: '11999990000',
        corporate_email: 'contato@x.com',
        website: 'https://x.com',
        address: 'Rua A, 1',
        userId: 'u1',
      });
    expect(res.status).toBe(200);
    const sqls = dbMocks.run.mock.calls.map(([sql]) => String(sql));
    expect(sqls.some((s) => s.includes('decision_maker_name'))).toBe(true);
    expect(sqls.some((s) => s.includes('corporate_email'))).toBe(true);
    expect(sqls.some((s) => s.includes('address'))).toBe(true);
    expect(logActivityMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'stage_changed', toValue: 'negociacao' }),
    );
  });
});

describe('POST /api/leads/:id/save', () => {
  it('404 quando lead não existe no tenant', async () => {
    dbMocks.exec.mockResolvedValueOnce(rows(['cnpj'], []));
    const res = await request(buildApp())
      .post('/api/leads/lead-x/save')
      .set('Cookie', cookie())
      .send({ name: 'X' });
    expect(res.status).toBe(404);
  });

  it('400 quando validação de campos falha', async () => {
    dbMocks.exec.mockResolvedValueOnce(rows(['cnpj', 'phone', 'corporate_email', 'decision_maker_email'], [['', '', '', '']]));
    formatLeadMocks.validateChangedLeadFields.mockReturnValueOnce(['Telefone inválido']);
    const res = await request(buildApp())
      .post('/api/leads/lead-1/save')
      .set('Cookie', cookie())
      .send({ phone: '123' });
    expect(res.status).toBe(400);
  });

  it('200 com payload completo: stage+reasons, campos, copies e reassignment', async () => {
    dbMocks.exec.mockImplementation(async (sql: any) => {
      const s = String(sql);
      if (s.includes('SELECT cnpj, phone'))
        return rows(['cnpj', 'phone', 'corporate_email', 'decision_maker_email'], [['', '', '', '']]);
      if (s.includes('SELECT stage FROM leads')) return rows(['stage'], [['prospecto']]);
      if (s.includes('SELECT assigned_to FROM leads')) return rows(['assigned_to'], [['u-old']]);
      return rows(['id'], []);
    });
    const res = await request(buildApp())
      .post('/api/leads/lead-1/save')
      .set('Cookie', cookie())
      .send({
        stage: 'contatado',
        lossReason: 'sem resposta',
        tags: ['quente'],
        cnpj: '11222333000181',
        phone: '11999990000',
        corporate_email: 'a@b.com',
        website: 'https://x.com',
        address: 'Rua B',
        decision_maker_name: 'Bia',
        decision_maker_title: 'CTO',
        decision_maker_email: 'bia@x.com',
        decision_maker_linkedin: 'https://li/bia',
        company_linkedin: 'https://li/empresa',
        assigned_to: 'u-new',
        activity_notes: 'nota',
        activity_context: 'ctx',
        userId: 'u1',
        copies: {
          cold_call: 'script liga',
          cold_email: 'script email',
          whatsapp: 'script zap',
          linkedin: 'script li',
          objection_matrix: 'obj',
          qualification_matrix: 'qual',
          ice_breaker: 'ice',
        },
      });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const sqls = dbMocks.run.mock.calls.map(([sql]) => String(sql));
    expect(sqls.some((s) => s.includes('loss_reason'))).toBe(true);
    expect(sqls.some((s) => s.includes('assigned_to'))).toBe(true);
    expect(sqls.some((s) => s.includes('activity_notes'))).toBe(true);
    expect(sqls.some((s) => s.includes('UPDATE messages'))).toBe(true);
    // stage_changed + reassigned
    const actions = logActivityMock.mock.calls.map((c) => (c[1] as any).action);
    expect(actions).toContain('stage_changed');
    expect(actions).toContain('reassigned');
  });

  it('200 payload mínimo não toca em campos ausentes', async () => {
    dbMocks.exec.mockImplementation(async (sql: any) => {
      const s = String(sql);
      if (s.includes('SELECT cnpj, phone'))
        return rows(['cnpj', 'phone', 'corporate_email', 'decision_maker_email'], [['', '', '', '']]);
      return rows(['id'], []);
    });
    const res = await request(buildApp())
      .post('/api/leads/lead-1/save')
      .set('Cookie', cookie())
      .send({});
    expect(res.status).toBe(200);
    expect(dbMocks.run).not.toHaveBeenCalled();
  });
});

/** Linha completa de lead para os fluxos SELECT * (enrich-news / generate-copies / cnpj-refresh). */
function fullLeadRow(overrides: Record<string, unknown> = {}) {
  const lead: Record<string, unknown> = {
    id: 'lead-1',
    name: 'Empresa Teste',
    campaign_id: 'camp-1',
    decision_maker_name: 'Ana',
    decision_maker_title: 'CEO',
    decision_maker_email: 'ana@x.com',
    decision_maker_emails: 'JSON-INVALIDO', // força o catch → fallback p/ decision_maker_email
    decision_maker_phone: '11999990000',
    decision_maker_phones: 'JSON-INVALIDO', // força o catch → fallback p/ phone
    phone: '1133330000',
    domain: 'empresa.com.br',
    cnpj: '11222333000181',
    ...overrides,
  };
  const columns = Object.keys(lead);
  const values = columns.map((c) => lead[c]);
  return rows(columns, [values]);
}

describe('POST /api/leads/:id/enrich-news', () => {
  it('404 quando lead não existe no tenant', async () => {
    dbMocks.exec.mockResolvedValueOnce(rows(['id'], []));
    const res = await request(buildApp())
      .post('/api/leads/lead-x/enrich-news')
      .set('Cookie', cookie())
      .send({});
    expect(res.status).toBe(404);
    expect(aiMocks.enrichLeadWithPublicNewsAndScripts).not.toHaveBeenCalled();
  });

  it('200 enriquece, faz upsert das 7 mensagens e responde com skippedSentMessages', async () => {
    dbMocks.exec.mockResolvedValueOnce(fullLeadRow());
    formatLeadMocks.upsertMessageWithVersioning
      .mockResolvedValueOnce({ content: 'c1', skipped: false })
      .mockResolvedValueOnce({ content: 'c2', skipped: true })
      .mockResolvedValue({ content: 'c', skipped: false });
    const res = await request(buildApp())
      .post('/api/leads/lead-1/enrich-news')
      .set('Cookie', cookie())
      .send({ pitch: 'Pitch custom', tone: 'formal' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.skippedSentMessages).toBe(true);
    expect(aiMocks.enrichLeadWithPublicNewsAndScripts).toHaveBeenCalled();
    // 7 canais → 7 upserts
    expect(formatLeadMocks.upsertMessageWithVersioning).toHaveBeenCalledTimes(7);
    expect(dbMocks.run).toHaveBeenCalledWith(
      expect.stringContaining('news_dossier'),
      expect.any(Array),
    );
  });
});

describe('POST /api/leads/:id/generate-copies', () => {
  it('404 quando lead não existe no tenant', async () => {
    dbMocks.exec.mockResolvedValueOnce(rows(['id'], []));
    const res = await request(buildApp())
      .post('/api/leads/lead-x/generate-copies')
      .set('Cookie', cookie())
      .send({});
    expect(res.status).toBe(404);
    expect(aiMocks.generateCopiesWithEngine).not.toHaveBeenCalled();
  });

  it('200 gera copys e faz upsert das 7 mensagens', async () => {
    dbMocks.exec.mockResolvedValueOnce(fullLeadRow({ decision_maker_emails: '["a@x.com","b@x.com"]' }));
    const res = await request(buildApp())
      .post('/api/leads/lead-1/generate-copies')
      .set('Cookie', cookie())
      .send({ force: true });
    expect(res.status).toBe(200);
    expect(res.body.engineUsed).toBe('ollama');
    expect(aiMocks.generateCopiesWithEngine).toHaveBeenCalled();
    expect(formatLeadMocks.upsertMessageWithVersioning).toHaveBeenCalledTimes(7);
    const lastCall = formatLeadMocks.upsertMessageWithVersioning.mock.calls.at(-1)![1] as any;
    expect(lastCall.force).toBe(true);
  });

  it('500 quando a IA lança', async () => {
    dbMocks.exec.mockResolvedValueOnce(fullLeadRow());
    aiMocks.generateCopiesWithEngine.mockRejectedValueOnce(new Error('ollama off'));
    const res = await request(buildApp())
      .post('/api/leads/lead-1/generate-copies')
      .set('Cookie', cookie())
      .send({});
    expect(res.status).toBe(500);
  });
});

describe('POST /api/leads/:id/copies/:channel/feedback', () => {
  it('400 quando feedback inválido', async () => {
    const res = await request(buildApp())
      .post('/api/leads/lead-1/copies/cold_email/feedback')
      .set('Cookie', cookie())
      .send({ feedback: 'gostei' });
    expect(res.status).toBe(400);
  });

  it('404 quando lead não pertence ao tenant', async () => {
    dbMocks.exec.mockResolvedValueOnce(rows(['id'], []));
    const res = await request(buildApp())
      .post('/api/leads/lead-x/copies/cold_email/feedback')
      .set('Cookie', cookie())
      .send({ feedback: 'used_as_is' });
    expect(res.status).toBe(404);
  });

  it('200 registra feedback na mensagem', async () => {
    dbMocks.exec.mockResolvedValueOnce(rows(['id'], [['lead-1']]));
    const res = await request(buildApp())
      .post('/api/leads/lead-1/copies/cold_email/feedback')
      .set('Cookie', cookie())
      .send({ feedback: 'edited' });
    expect(res.status).toBe(200);
    expect(res.body.feedback).toBe('edited');
    const updateCall = dbMocks.run.mock.calls.find(([sql]) =>
      String(sql).includes('UPDATE messages SET feedback'),
    );
    expect(updateCall).toBeDefined();
    expect(updateCall![1]).toEqual(['edited', 'msg-lead-1-cold_email']);
  });
});

describe('POST /api/leads/:id/cnpj-refresh', () => {
  it('404 quando lead não existe no tenant', async () => {
    dbMocks.exec.mockResolvedValueOnce(rows(['id'], []));
    const res = await request(buildApp())
      .post('/api/leads/lead-x/cnpj-refresh')
      .set('Cookie', cookie())
      .send({});
    expect(res.status).toBe(404);
    expect(cnpjMocks.resolveAndEnrichCnpjForLead).not.toHaveBeenCalled();
  });

  it('200 atualiza dados de CNPJ no lead', async () => {
    dbMocks.exec.mockResolvedValueOnce(fullLeadRow());
    cnpjMocks.resolveAndEnrichCnpjForLead.mockResolvedValueOnce({
      cnpj: '11222333000181',
      razao_social: 'EMPRESA TESTE LTDA',
      situacao_cadastral: 'ATIVA',
      cnae_fiscal: '4930201',
      cnae_fiscal_descricao: 'Transporte rodoviário',
      capital_social: '100000',
      qsa: [{ nome_socio: 'Ana' }],
    });
    const res = await request(buildApp())
      .post('/api/leads/lead-1/cnpj-refresh')
      .set('Cookie', cookie())
      .send({ cnpj: '11.222.333/0001-81' });
    expect(res.status).toBe(200);
    expect(res.body.cnpjData.razao_social).toBe('EMPRESA TESTE LTDA');
    const updateCall = dbMocks.run.mock.calls.find(([sql]) =>
      String(sql).includes('razao_social'),
    );
    expect(updateCall).toBeDefined();
    expect(updateCall![1][6]).toBe(JSON.stringify([{ nome_socio: 'Ana' }]));
  });
});

describe('GET /api/leads/:id/evidence', () => {
  it('404 quando lead não pertence ao tenant', async () => {
    dbMocks.exec.mockResolvedValueOnce(rows(['id'], []));
    const res = await request(buildApp())
      .get('/api/leads/lead-x/evidence')
      .set('Cookie', cookie());
    expect(res.status).toBe(404);
    expect(evidenceMocks.getFieldEvidence).not.toHaveBeenCalled();
  });

  it('200 devolve evidências do lead', async () => {
    dbMocks.exec.mockResolvedValueOnce(rows(['id'], [['lead-1']]));
    evidenceMocks.getFieldEvidence.mockResolvedValueOnce([{ field: 'cnpj', value: 'x' }]);
    const res = await request(buildApp())
      .get('/api/leads/lead-1/evidence')
      .set('Cookie', cookie());
    expect(res.status).toBe(200);
    expect(res.body.evidence).toHaveLength(1);
  });
});
