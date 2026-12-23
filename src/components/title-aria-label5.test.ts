import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

describe('title nativo icon-only — aria-label equivalente subconjunto 5 (id3771/id3823)', () => {
  it('BitrixExtractionPanel: remover do histórico tem nome acessível', () => {
    const source = read('src/features/integrations/components/BitrixExtractionPanel.tsx');
    expect(source).toContain('aria-label="Remover do histórico (apaga os arquivos gerados)"');
  });

  it('BitrixSyncRulesPanel: remover regra e toggle expõem motivo de permissão', () => {
    const source = read('src/features/integrations/components/BitrixSyncRulesPanel.tsx');
    expect(source).toContain(
      "'Remover regra — requer permissão de Gestor ou Administrador'",
    );
    expect(source).toContain(
      'regra de sincronização automática — requer permissão de Gestor ou Administrador',
    );
  });

  it('OcrCapturePanel: links icon-only têm nome acessível', () => {
    const source = read(
      'src/features/prospecting/components/prospecting-hub/OcrCapturePanel.tsx',
    );
    expect(source).toContain('aria-label="Testar no WhatsApp Web"');
    expect(source).toContain('aria-label="Abrir site"');
  });

  it('ModuleNavPanel: módulo mobile-only expõe o motivo no nome acessível', () => {
    const source = read('src/components/layout/ModuleNavPanel.tsx');
    expect(source).toContain(
      'aria-label={mobileOnly ? `${m.label} — disponível no aplicativo mobile` : undefined}',
    );
  });

  it('Button: tamanho icon deriva aria-label do title sem sobrescrever o consumidor', () => {
    const source = read('src/components/ui/Button.tsx');
    expect(source).toContain(
      "const isIconSize = size === 'icon' || size === 'icon-sm' || size === 'icon-lg';",
    );
    expect(source).toContain('aria-label={ariaLabel ?? (isIconSize ? title : undefined)}');
  });
});
