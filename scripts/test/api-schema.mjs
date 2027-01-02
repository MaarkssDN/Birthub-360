#!/usr/bin/env node
// Roda o Schemathesis do .venv-opensource em qualquer SO (Windows: Scripts\*.exe,
// Linux/macOS: bin/*). O script npm antigo fixava o caminho Windows e quebrava
// fora dele. Argumentos extras sao repassados ao schemathesis.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const candidates =
  process.platform === 'win32'
    ? [join(root, '.venv-opensource', 'Scripts', 'schemathesis.exe')]
    : [join(root, '.venv-opensource', 'bin', 'schemathesis')];
const bin = candidates.find((p) => existsSync(p));
if (!bin) {
  console.error(
    `Schemathesis nao encontrado em ${candidates[0]}. ` +
      'Crie o venv: python -m venv .venv-opensource e instale requirements-dev.txt.',
  );
  process.exit(1);
}
const args = ['run', 'docs/openapi.yaml', '--url', 'http://127.0.0.1:3000', ...process.argv.slice(2)];
const result = spawnSync(bin, args, { cwd: root, stdio: 'inherit' });
if (result.error) {
  console.error(`Falha ao executar ${bin}: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
