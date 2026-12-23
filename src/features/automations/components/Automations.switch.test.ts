import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'Automations.tsx'),
  'utf8',
);

describe('Automations switch acessível', () => {
  it('nome estável independente do estado, estado via aria-checked', () => {
    expect(source).toContain('aria-label={`Automação ${item.name}`}');
    expect(source).toContain('aria-checked={item.enabled}');
    expect(source).not.toContain("item.enabled ? 'Pausar' : 'Ativar'");
  });

  it('disabled sem canManage comunica o motivo', () => {
    expect(source).toContain('disabled={!canManage}');
    expect(source).toContain('automation-switch-reason-${item.id}');
    expect(source).toContain(
      'Requer permissão de Gestor ou Administrador para ativar ou pausar',
    );
  });

  it('com permissão não expõe motivo nem describedby', () => {
    expect(source).toContain('canManage ? undefined');
    expect(source).toContain('{!canManage && (');
  });
});
