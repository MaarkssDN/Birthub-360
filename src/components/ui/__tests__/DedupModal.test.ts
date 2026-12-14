import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const uiDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (name: string) => readFileSync(join(uiDir, name), 'utf8');

describe('dedup Modal/BottomSheet — deprecação preparada', () => {
  it('ambos marcados @deprecated apontando p/ Dialog/Drawer e fora do barrel', () => {
    expect(read('Modal.tsx')).toContain('@deprecated');
    expect(read('Modal.tsx')).toContain('Dialog');
    expect(read('BottomSheet.tsx')).toContain('@deprecated');
    expect(read('BottomSheet.tsx')).toContain('Drawer');
    const barrel = read('index.ts');
    expect(barrel).not.toContain("./Modal.js'");
    expect(barrel).not.toContain("./BottomSheet.js'");
    // Substitutos seguem exportados.
    expect(barrel).toContain("./Dialog.js'");
    expect(barrel).toContain("./Drawer.js'");
  });
});
