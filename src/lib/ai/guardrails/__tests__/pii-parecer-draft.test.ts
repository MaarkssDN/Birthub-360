import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderParecerDraft } from '../pii-parecer-draft.js';
import { runShadowDay } from '../pii-shadow-daily.js';
import type { ShadowLedgerEntry } from '../pii-shadow-ledger.js';

const SHA = '209f045d354b51c63ae4a45870de1e8a76477e2a';

describe('minuta do parecer do piloto', () => {
  it('livro atual (1/7, sem CI) gera minuta INCOMPLETO com pendências', () => {
    const ledger = JSON.parse(readFileSync('src/lib/ai/guardrails/SHADOW-LEDGER.json', 'utf8')) as {
      codeSha: string;
      ciGreenOn: string | null;
      entries: ShadowLedgerEntry[];
    };
    const draft = renderParecerDraft(ledger);
    expect(draft).toContain('INCOMPLETO');
    expect(draft).toContain('1/7 dias');
    expect(draft).toContain('CI verde no head exato: NÃO REGISTRADO');
    expect(draft).toContain('decisão do Marcelo');
    expect(draft).not.toMatch(/@|aprovado para produção/i);
    // Minuta registrada no repo confere com a geração a partir do livro.
    const recorded = readFileSync('src/lib/ai/guardrails/PARECER-MINUTA.md', 'utf8');
    expect(recorded).toBe(draft);
  });

  it('7 dias + CI verde gera PRONTO PARA PARECER com prazo', () => {
    const entries: ShadowLedgerEntry[] = [
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
    ].map((date, i) => ({ date, sha: SHA, report: runShadowDay(20261213 + i) }));
    const draft = renderParecerDraft({ codeSha: SHA, ciGreenOn: '2026-12-15', entries });
    expect(draft).toContain('PRONTO PARA PARECER');
    expect(draft).toContain('Parecer devido até: 2026-12-26');
    expect(draft).toContain('Recall Tier 1 (pior dia): 100,00%');
  });
});
