import { describe, expect, it } from 'vitest';
import { buildExecutiveSummaryMetrics } from '../dailyExecutiveSummary.worker.js';

// FIX-LEADS-58: snapshot legado/importado com artefato de cópia (fullwidth/zero-width) não pode
// zerar ganhos/perdidos/novos do resumo executivo nem duplicar o mesmo lead nas duas grafias.
describe('buildExecutiveSummaryMetrics — artefato de cópia', () => {
  it('status em variante conta na forma limpa', () => {
    const metrics = buildExecutiveSummaryMetrics([
      { id: 'lead-1', status: 'Ｃｏｎｖｅｒｔｉｄｏ＿ｅｍ＿Ｏｐｏｒｔｕｎｉｄａｄｅ', score: 90 },
      { id: 'lead-2', status: 'Lead_Desqualificado​', score: 10 },
      { id: 'lead-3', status: 'Ｌｅａｄ＿Ｒｅｃｅｂｉｄｏ', score: 50 },
      { id: 'lead-4', status: 'Qualificacao_SDR', score: 40 },
    ]);
    expect(metrics).toMatchObject({ total: 4, ganhos: 1, perdidos: 1, novos: 1 });
    expect(metrics.reportData).toContain('Convertidos em Oportunidade: 1');
    expect(metrics.reportData).toContain('- Status: Convertido_em_Oportunidade, Score: 90');
  });

  it('mesmo lead nas duas grafias conta uma vez só', () => {
    const metrics = buildExecutiveSummaryMetrics([
      { id: 'lead-1', status: 'Lead_Recebido', score: 50 },
      { id: 'ｌｅａｄ-１', status: 'Ｌｅａｄ＿Ｒｅｃｅｂｉｄｏ', score: 50 },
    ]);
    expect(metrics).toMatchObject({ total: 1, novos: 1 });
  });

  it('status só-invisível não conta nem vai cru à amostra; score textual em variante casa', () => {
    const metrics = buildExecutiveSummaryMetrics([
      { id: 'lead-1', status: '​​', score: '８０' },
      { id: 'lead-2', status: null, score: '​' },
    ]);
    expect(metrics).toMatchObject({ total: 2, ganhos: 0, perdidos: 0, novos: 0 });
    expect(metrics.reportData).toContain('- Status: Sem status, Score: 80');
    expect(metrics.reportData).toContain('- Status: Sem status, Score: N/A');
  });

  it('status fora do domínio segue fora das contagens, sem inventar', () => {
    const metrics = buildExecutiveSummaryMetrics([
      { id: 'lead-1', status: 'Negocios_Ganhos', score: 70 },
    ]);
    expect(metrics).toMatchObject({ total: 1, ganhos: 0, perdidos: 0, novos: 0 });
    expect(metrics.reportData).toContain('- Status: Negocios_Ganhos, Score: 70');
  });
});
