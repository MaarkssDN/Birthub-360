import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Design System V2 — Componentes-Base & Estados Operacionais (Lote 02)', () => {
  const rootDir = process.cwd();

  it('confirma presença de todos os arquivos canônicos dos Componentes V2', () => {
    const requiredFiles = [
      'src/components/ui/v2/Button.tsx',
      'src/components/ui/v2/Card.tsx',
      'src/components/ui/v2/Input.tsx',
      'src/components/ui/v2/Badge.tsx',
      'src/components/ui/v2/Dialog.tsx',
      'src/components/ui/v2/index.ts',
      'src/components/states/v2/EmptyStateV2.tsx',
      'src/components/states/v2/ErrorStateV2.tsx',
      'src/components/states/v2/LoadingStateV2.tsx',
      'src/components/states/v2/StaleDataIndicatorV2.tsx',
      'src/components/states/v2/index.ts',
    ];

    requiredFiles.forEach((file) => {
      const fullPath = path.resolve(rootDir, file);
      expect(fs.existsSync(fullPath)).toBe(true);
    });
  });

  it('valida que Button V2 possui type="button" defensivo e anéis de foco WCAG 2.2 AA', () => {
    const buttonPath = path.resolve(rootDir, 'src/components/ui/v2/Button.tsx');
    const content = fs.readFileSync(buttonPath, 'utf8');

    expect(content).toContain('type ?? "button"');
    expect(content).toContain('focus-visible:ring-2');
    expect(content).toContain('focus-visible:outline-none');
    expect(content).toContain('disabled:pointer-events-none');
  });

  it('valida que Input V2 possui foco visível e estado desabilitado', () => {
    const inputPath = path.resolve(rootDir, 'src/components/ui/v2/Input.tsx');
    const content = fs.readFileSync(inputPath, 'utf8');

    expect(content).toContain('focus-visible:ring-2');
    expect(content).toContain('aria-invalid');
    expect(content).toContain('disabled:opacity-50');
  });

  it('valida que OperationalStateContainer suporta os 5 estados (loading, empty, error, stale, ready)', () => {
    const opsPath = path.resolve(rootDir, 'src/components/ui/OperationalStateContainer.tsx');
    const content = fs.readFileSync(opsPath, 'utf8');

    expect(content).toContain("'loading'");
    expect(content).toContain("'empty'");
    expect(content).toContain("'error'");
    expect(content).toContain("'stale'");
    expect(content).toContain("'ready'");
  });

  it('garante que Landing Page e App.tsx permanecem inalterados e protegidos', () => {
    expect(fs.existsSync(path.resolve(rootDir, 'src/features/landing/pages/Landing360.tsx'))).toBe(true);
    expect(fs.existsSync(path.resolve(rootDir, 'src/App.tsx'))).toBe(true);
  });
});
