import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guarda S6 (Safira 98 / decisão de Marcelo 2026-12-13): nenhum segredo de
 * webhook Bitrix pode ser salvo no navegador. O botão "Salvar webhook neste
 * navegador" do portal-comercial standalone gravava a URL do webhook ofuscada
 * por XOR reversível em localStorage (`atlas-extrator-bitrix-webhook`) — fora
 * de qualquer inventário centralizado. A ferramenta foi aposentada em 09/2026
 * e o código removido; este teste impede a reintrodução silenciosa.
 */
const FORBIDDEN = [
  /salvar webhook/i,
  /esquecer webhook/i,
  /CHAVE_WEBHOOK_LOCAL/,
  /atlas-extrator-bitrix-webhook/,
];

const SCAN_ROOTS = ['public/tools', 'src/features/integrations/bitrix'];
const SCAN_EXTENSIONS = new Set(['.html', '.js', '.ts', '.tsx']);

function collectFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...collectFiles(full));
    } else if (SCAN_EXTENSIONS.has(path.extname(entry))) {
      files.push(full);
    }
  }
  return files;
}

describe('webhook secret storage guard (S6) — desenho de auth Bitrix #856 (docs + guard, sem código de auth)', () => {
describe('webhook secret storage guard (S6)', () => {
  it('nenhum arquivo servido/integração Bitrix salva webhook em localStorage', () => {
    const offenders: string[] = [];
    for (const root of SCAN_ROOTS) {
      for (const file of collectFiles(path.resolve(process.cwd(), root))) {
        if (file.endsWith('webhookSecretStorage.guard.test.ts')) continue;
        const content = readFileSync(file, 'utf8');
        for (const pattern of FORBIDDEN) {
          if (pattern.test(content)) {
            offenders.push(`${path.relative(process.cwd(), file)} :: ${pattern}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
