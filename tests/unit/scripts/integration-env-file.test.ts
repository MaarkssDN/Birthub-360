import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { loadOrInitializeTestEnv } from '../../../scripts/test/prepare-integration-env.js';

const directories: string[] = [];

function files() {
  const root = mkdtempSync(join(tmpdir(), 'fixture-env-'));
  directories.push(root);
  return { root, target: join(root, '.env.test'), example: join(root, '.env.test.example') };
}

describe('isolated integration environment file', () => {
  afterEach(() => {
    for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('publishes a complete fixture and removes only its staging directory', () => {
    const { root, target, example } = files();
    writeFileSync(example, 'NODE_ENV=test\nFIXTURE_ONLY=true\n');
    const result = loadOrInitializeTestEnv(target, example, undefined);

    expect(result).toEqual({ content: 'NODE_ENV=test\nFIXTURE_ONLY=true\n', initialized: true });
    expect(readFileSync(target, 'utf-8')).toBe(result.content);
    expect(readdirSync(root).sort()).toEqual(['.env.test', '.env.test.example']);
  });

  it('lets simultaneous fixture initialization publish exactly one complete file', async () => {
    const { root, target, example } = files();
    writeFileSync(example, 'NODE_ENV=test\nFIXTURE_ONLY=true\n');
    const helper = pathToFileURL(resolve('scripts/test/prepare-integration-env.js')).href;
    const code = `
      const { loadOrInitializeTestEnv } = await import(process.argv[2]);
      const result = loadOrInitializeTestEnv(process.argv[3], process.argv[4], undefined);
      process.stdout.write(JSON.stringify(result));
    `;
    const run = promisify(execFile);
    const invoke = () =>
      run(process.execPath, ['--input-type=module', '-e', code, 'fixture-only', helper, target, example]);
    const results = (await Promise.all([invoke(), invoke()])).map(({ stdout }) => JSON.parse(stdout));

    expect(results.filter((r) => r.initialized)).toHaveLength(1);
    expect(results.every((r) => r.content === 'NODE_ENV=test\nFIXTURE_ONLY=true\n')).toBe(true);
    expect(readFileSync(target, 'utf-8')).toBe(results[0].content);
    expect(readdirSync(root).sort()).toEqual(['.env.test', '.env.test.example']);
  });

  it('preserves an existing fixture even if no template is available', () => {
    const { target, example } = files();
    writeFileSync(target, 'NODE_ENV=test\n');
    expect(loadOrInitializeTestEnv(target, example, undefined)).toEqual({
      content: 'NODE_ENV=test\n',
      initialized: false,
    });
    expect(readFileSync(target, 'utf-8')).toBe('NODE_ENV=test\n');
  });

  it('fails without inventing a configuration when both files are missing', () => {
    const { root, target, example } = files();
    expect(() => loadOrInitializeTestEnv(target, example, undefined)).toThrow(
      '.env.test não encontrado e .env.test.example ausente.',
    );
    expect(readdirSync(root)).toEqual([]);
  });
});
