import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const viewers = 'src/features/landing/components/pillars/viewers';

describe('landing quote semantics (id4176)', () => {
  it('transcrição do cliente é blockquote sem aspas literais', () => {
    const s = read(`${viewers}/EngajamentoViewer.tsx`);
    expect(s).toContain('<blockquote');
    expect(s).toContain('Perfeito. Gostei da integração nativa');
    expect(s).not.toContain('&quot;Perfeito');
  });

  it('objeção inline é q sem aspas literais', () => {
    const s = read(`${viewers}/IaCopilotViewer.tsx`);
    expect(s).toContain('<q>Orçamento congelado até o próximo trimestre</q>');
    expect(s).not.toContain('&quot;Orçamento');
  });

  it('exemplo de objeção Act4 é blockquote sem aspas literais', () => {
    const s = read('src/features/landing/luxury/components/Act4TacticalEngine.tsx');
    expect(s).toContain('<blockquote className="text-sm text-[#F8F9FF] italic">');
    expect(s).not.toContain('&quot;Precisamos');
  });

  it('template de mensagem é q sem aspas tipográficas literais', () => {
    const s = read(`${viewers}/SocialSellingViewer.tsx`);
    expect(s).toContain('<q>');
    expect(s).not.toContain('“Olá');
    expect(s).not.toContain('dias…”');
  });
});
