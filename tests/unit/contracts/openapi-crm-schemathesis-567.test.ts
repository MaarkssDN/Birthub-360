// @vitest-environment node
/**
 * Contrato × comportamento real (PR #567, Schemathesis ST103): as respostas que o servidor de fato
 * devolve nas operações de CRM abaixo (404 de AppError, 400 de corpo/JSON inválido, 409 de conflito,
 * 503/502 de IA) precisam estar documentadas em `docs/openapi.yaml`.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Doc = { paths: Record<string, Record<string, { responses?: Record<string, unknown> }>> };
const doc = parse(readFileSync('docs/openapi.yaml', 'utf8')) as Doc;

const expected: Array<[string, string, string[]]> = [
  ['delete', '/activities/{id}', ['404']],
  ['delete', '/contacts/{id}', ['404']],
  ['delete', '/leads/{leadId}/attachments/{attachmentId}', ['404']],
  ['delete', '/leads/{leadId}/notes/{noteId}', ['404']],
  ['delete', '/lgpd/titular/{contactId}', ['404']],
  ['delete', '/playbook/objection-matrix/{id}', ['404']],
  ['delete', '/playbook/qualification-matrix/{id}', ['404']],
  ['get', '/activities', ['400']],
  ['get', '/leads/{leadId}/attachments', ['404']],
  ['get', '/lgpd/titular/{contactId}/export', ['404']],
  ['post', '/activities/{id}/snooze', ['400', '404']],
  ['post', '/leads/{leadId}/notes', ['404']],
  ['post', '/leads/enrich-batch', ['400']],
  ['post', '/team', ['409']],
  ['post', '/team/invite', ['400', '409']],
  ['put', '/team/{memberId}/role', ['400', '404', '409']],
  ['post', '/contacts', ['404']],
  ['post', '/copiloto-ia/leads/{leadId}/deal-health', ['404']],
  ['post', '/crm/deals/{leadId}/items', ['400', '404']],
  ['put', '/crm/documents/{id}', ['400', '404']],
  ['post', '/bitrix/connect', ['400']],
  ['post', '/bitrix/daily-plan/sync', ['400']],
  ['post', '/bitrix/deals/import', ['400']],
  ['post', '/bitrix/extractions', ['400']],
  ['post', '/bitrix/leads/import', ['400']],
  ['post', '/bitrix/leads/{leadId}/comment', ['400']],
  ['post', '/bitrix/sync-rules', ['400']],
  ['put', '/bitrix/connections/{connectionId}/inbound-events', ['400']],
  ['put', '/bitrix/sync-rules/{id}', ['400']],
  ['post', '/commercial-intelligence/predictive/rebalance/approvals', ['400']],
  ['get', '/leads/{leadId}/notes', ['404']],
  ['post', '/leads', ['409']],
  ['post', '/crm/leads/{id}/convert', ['409']],
  ['put', '/contacts/{id}', ['404']],
  ['put', '/activities/{id}', ['404']],
  ['put', '/playbook/objection-matrix/{id}', ['404']],
  ['put', '/playbook/qualification-matrix/{id}', ['404']],
  ['put', '/crm/documents/{id}/status', ['400', '404']],
  ['get', '/gamification/coaching', ['409', '502']],
  ['post', '/gamification/coaching/weekly', ['400', '409', '502']],
];

describe('docs/openapi.yaml — respostas reais das operações de CRM do PR #567', () => {
  it.each(expected)('%s %s documenta %j', (method, path, codes) => {
    const responses = Object.keys(doc.paths[path]?.[method]?.responses ?? {});
    for (const code of codes) expect(responses).toContain(code);
  });

  it('PUT /companies/{id} e PUT /crm/documents/{id} exigem o que o Zod exige (sem string vazia)', () => {
    const text = readFileSync('docs/openapi.yaml', 'utf8');
    expect(text).toMatch(/legalName: \{ type: string, minLength: 1 \}/);
    expect(text).toMatch(/tradeName: \{ type: string, minLength: 1 \}/);
    const put = doc.paths['/crm/documents/{id}']?.put as unknown as {
      requestBody: { content: { 'application/json': { schema: { required: string[] } } } };
    };
    expect(put.requestBody.content['application/json'].schema.required).toEqual(
      expect.arrayContaining(['title', 'lineItems']),
    );
  });
});
