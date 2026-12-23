import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('disabled/title fix3 — motivos não-permissão no nome acessível (id3844)', () => {
  it('WorkspaceReadySection: ação travada expõe lockedReason no aria-label', () => {
    const src = read('src/components/workspace/WorkspaceReadySection.tsx');
    expect(src).toContain('`${displayLabel} — ${qa.lockedReason}`');
  });

  it('LeadActionBar: WhatsApp sem telefone expõe o motivo', () => {
    const src = read('src/features/crm/components/LeadActionBar.tsx');
    expect(src).toContain("'WhatsApp — este lead não possui telefone cadastrado'");
  });

  it('LiveSupervisor: intervenção restrita a supervisores no nome', () => {
    const src = read('src/features/voice-hub/components/LiveSupervisor/LiveSupervisor.tsx');
    expect(src).toContain(
      "'Intervir na chamada — apenas supervisores podem intervir nesta chamada'",
    );
  });

  it('TopBar: Publish com erros expõe corrigir validação', () => {
    const src = read('src/features/voice-hub/components/studio/panels/TopBar.tsx');
    expect(src).toContain("'Publish — corrija os erros de validação antes de publicar'");
  });

  it('Developers: chave revogada nomeada (icon-only sempre com nome)', () => {
    const src = read('src/features/voice-hub/pages/Dashboard/Developers.tsx');
    expect(src).toContain('`Chave ${k.name} já revogada`');
    expect(src).toContain('`Revogar chave ${k.name}`');
  });

  it('KanbanCard: enriquecimento em andamento no nome', () => {
    const src = read('src/features/crm/components/KanbanCard.tsx');
    expect(src).toContain("'Enriquecer — enriquecimento automático em andamento'");
  });

  it('DailyPlanHub: item concluído nomeado (icon-only sempre com nome)', () => {
    const src = read('src/features/commercial-intelligence/components/DailyPlanHub.tsx');
    expect(src).toContain('`${item.title} — concluído`');
    expect(src).toContain('`Marcar ${item.title} como concluído`');
  });
});
