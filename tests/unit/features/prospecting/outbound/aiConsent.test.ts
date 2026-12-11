import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '@/config/env.js';
import {
  chatWithLLaMA3,
  enrichLeadWithPublicNewsAndScripts,
  generateCopiesWithEngine,
} from '@/features/prospecting/outbound/server/ai.js';
import { getRecentAiGenerationLogs } from '@/features/prospecting/outbound/server/aiGenerationLog.js';
import type { AIConfig, DecisionMaker, Lead } from '@/features/prospecting/outbound/types.js';

const gemini = vi.hoisted(() => ({ generateContent: vi.fn() }));
vi.mock('@google/genai', () => ({
  GoogleGenAI: vi.fn(function () {
    return { models: { generateContent: gemini.generateContent } };
  }),
}));

const groqConfig: AIConfig = {
  provider: 'groq',
  groqApiKey: 'chave-de-teste',
  groqModel: 'llama-teste',
  ollamaModel: 'llama3',
  geminiModel: '',
  temperature: 0.7,
  maxTokens: 200,
};
const lead: Lead = {
  id: 'lead-consent',
  name: 'Transportadora Sintética',
  address: '',
  domain: '',
  phone: '',
  website: '',
  rating: 0,
  total_ratings: 0,
  decision_makers: [],
};
const dm: DecisionMaker = {
  name: 'Maria Sintética',
  email: 'maria@empresa-sintetica.test',
  title: 'Diretora',
  linkedin: '',
};
const groqOk = () =>
  Response.json({
    choices: [{ message: { content: JSON.stringify({ cold_call: 'Roteiro simulado' }) } }],
  });

// company do outbound legado → organizationId canônico (OUTBOUND_COMPANY_ORGANIZATION_MAP).
const COMPANY_MAP = 'tenant-a=org-a,tenant-b=org-b';

describe('Prospecção outbound — gate de consentimento LGPD para IA externa', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    gemini.generateContent.mockReset();
    gemini.generateContent.mockResolvedValue({ text: '{}' });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('OUTBOUND_COMPANY_ORGANIZATION_MAP', COMPANY_MAP);
    env.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = undefined;
  });
  afterEach(() => {
    env.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = undefined;
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('copies sem consentimento: nenhum provedor externo é chamado, cai no motor local e registra', async () => {
    const result = await generateCopiesWithEngine(lead, 'pitch', groqConfig, dm, [], 'tenant-a');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(gemini.generateContent).not.toHaveBeenCalled();
    expect(result.engineUsed).toBe('Motor local (sem consentimento LGPD para IA externa)');
    const blocked = getRecentAiGenerationLogs(200).filter(
      (e) => e.engine === 'blocked_no_consent' && e.leadId === 'lead-consent',
    );
    expect(blocked.length).toBeGreaterThan(0);
    expect(blocked[0].success).toBe(false);
    expect(blocked[0].error).toContain('Consentimento/base legal LGPD');
    expect(blocked[0].error).toContain('org-a');
  });

  it('copies sem tenant (undefined) também falha fechado', async () => {
    env.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = '*';
    await generateCopiesWithEngine(lead, 'pitch', groqConfig, dm);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(gemini.generateContent).not.toHaveBeenCalled();
  });

  it('copies com consentimento da organização mapeada: Groq é chamado normalmente', async () => {
    env.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = 'org-a';
    fetchMock.mockResolvedValueOnce(groqOk());
    const result = await generateCopiesWithEngine(lead, 'pitch', groqConfig, dm, [], 'tenant-a');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('api.groq.com');
    expect(result.engineUsed).toContain('Groq');
  });

  it('copies: consentimento de OUTRA organização não vale', async () => {
    env.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = 'org-b';
    await generateCopiesWithEngine(lead, 'pitch', groqConfig, dm, [], 'tenant-a');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(gemini.generateContent).not.toHaveBeenCalled();
  });

  it('copies: a company crua na lista de consentimento não libera (só o organizationId vale)', async () => {
    env.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = 'tenant-a';
    await generateCopiesWithEngine(lead, 'pitch', groqConfig, dm, [], 'tenant-a');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(gemini.generateContent).not.toHaveBeenCalled();
  });

  it('copies: company sem mapeamento falha fechado mesmo com `*`', async () => {
    env.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = '*';
    await generateCopiesWithEngine(lead, 'pitch', groqConfig, dm, [], 'tenant-sem-mapa');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(gemini.generateContent).not.toHaveBeenCalled();
  });

  it('enrichment sem consentimento: Gemini e Groq bloqueados, fallback local', async () => {
    const result = await enrichLeadWithPublicNewsAndScripts(
      { ...lead, decision_makers: [dm] },
      'pitch',
      groqConfig,
      'consultivo',
      [],
      'tenant-a',
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(gemini.generateContent).not.toHaveBeenCalled();
    expect(result.engineUsed).toBe('Motor local (sem consentimento LGPD para IA externa)');
    expect(result.news_dossier.recent_news).toEqual([]);
  });

  it('enrichment com consentimento: tenta o provedor externo (Gemini primeiro)', async () => {
    env.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = 'org-a';
    await enrichLeadWithPublicNewsAndScripts(
      { ...lead, decision_makers: [dm] },
      'pitch',
      groqConfig,
      'consultivo',
      [],
      'tenant-a',
    );
    expect(gemini.generateContent).toHaveBeenCalledTimes(1);
  });

  it('chat sem consentimento: nada sai para Groq/Gemini e o motivo fica visível', async () => {
    const result = await chatWithLLaMA3([], 'Fale com Maria sobre a frota', groqConfig, 'tenant-a');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(gemini.generateContent).not.toHaveBeenCalled();
    expect(result.modelUsed).toBe('Atlas Native Engine');
    expect(result.text).toContain('Consentimento/base legal LGPD');
  });

  it('chat com consentimento: Groq é chamado', async () => {
    env.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = 'org-a';
    fetchMock.mockResolvedValueOnce(
      Response.json({ choices: [{ message: { content: 'Resposta simulada' } }] }),
    );
    const result = await chatWithLLaMA3([], 'Oi', groqConfig, 'tenant-a');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.modelUsed).toContain('Groq');
  });

  it('Ollama (motor local) não exige consentimento', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ message: { content: 'ok local' } }));
    const result = await chatWithLLaMA3(
      [],
      'Oi',
      { ...groqConfig, provider: 'ollama' },
      'tenant-a',
    );
    expect(result.modelUsed).toContain('Ollama');
  });
});
