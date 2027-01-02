import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const GIT_BASH_WIN = 'C:\\Program Files\\Git\\bin\\bash.exe';
const bashBin =
  process.platform === 'win32' && existsSync(GIT_BASH_WIN) ? GIT_BASH_WIN : 'bash';
const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'bh360-backup-checksum-'));
  tempDirs.push(dir);
  return dir;
}

function toBashPath(p: string): string {
  if (process.platform !== 'win32') return p;
  return p.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
}

function baseEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}),
    PATH: [
      ...(extra.PATH_PREFIX ? [extra.PATH_PREFIX] : []),
      ...(process.platform === 'win32'
        ? [join(GIT_BASH_WIN, '..', '..', 'usr', 'bin'), join(GIT_BASH_WIN, '..')]
        : ['/usr/local/bin', '/usr/bin', '/bin']),
    ].join(delimiter),
    ...extra,
  };
}

function runScript(scriptRel: string, args: string[], env: NodeJS.ProcessEnv, cwd: string) {
  const script = resolve(process.cwd(), scriptRel).replace(/\\/g, '/');
  return spawnSync(bashBin, [toBashPath(script), ...args.map(toBashPath)], {
    encoding: 'utf8',
    env,
    cwd,
  });
}

const DUMP = '-- PostgreSQL database dump\nCREATE TABLE t (id int);\n';

function writeDump(dir: string, withSidecar: 'ok' | 'bad' | 'none'): string {
  const file = join(dir, 'backup.sql');
  writeFileSync(file, DUMP);
  if (withSidecar !== 'none') {
    const sha =
      withSidecar === 'ok'
        ? createHash('sha256').update(DUMP).digest('hex')
        : '0'.repeat(64);
    writeFileSync(`${file}.sha256`, `${sha}  backup.sql\n`);
  }
  return file;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('backup checksum sidecar (19 BRUNO)', () => {
  it('backup.sh gera sidecar .sha256 que confere com o dump', () => {
    const dir = makeTempDir();
    const binDir = makeTempDir();
    const pgDump = join(binDir, 'pg_dump');
    writeFileSync(pgDump, `#!/usr/bin/env bash\nprintf '%s' '${DUMP.replace(/\n/g, '\\n')}'\n`);
    chmodSync(pgDump, 0o755);
    const backupDir = join(dir, 'backups');
    const r = runScript(
      'scripts/backup.sh',
      [],
      baseEnv({ PATH_PREFIX: binDir, BACKUP_DIR: toBashPath(backupDir) }),
      dir,
    );
    expect(r.status, r.stderr).toBe(0);
    const files = readdirSync(backupDir);
    const sql = files.find((f) => f.endsWith('.sql'));
    expect(sql).toBeTruthy();
    expect(files).toContain(`${sql}.sha256`);
    const sidecar = readFileSync(join(backupDir, `${sql}.sha256`), 'utf8');
    const expected = createHash('sha256')
      .update(readFileSync(join(backupDir, sql as string)))
      .digest('hex');
    expect(sidecar).toContain(expected);
  });

  it('restore.sh falha fechado sem sidecar e sem opt-in', () => {
    const dir = makeTempDir();
    const file = writeDump(dir, 'none');
    const r = runScript('scripts/restore.sh', [file, 'db_alvo'], baseEnv(), dir);
    expect(r.status).not.toBe(0);
    expect(r.stdout + r.stderr).toContain('RESTORE_ALLOW_NO_CHECKSUM');
  });

  it('restore.sh aborta com sidecar divergente', () => {
    const dir = makeTempDir();
    const file = writeDump(dir, 'bad');
    const r = runScript('scripts/restore.sh', [file, 'db_alvo'], baseEnv(), dir);
    expect(r.status).not.toBe(0);
    expect(r.stdout + r.stderr).toContain('checksum nao confere');
  });

  it('restore.sh exige alvo explicito mesmo com checksum ok', () => {
    const dir = makeTempDir();
    const file = writeDump(dir, 'ok');
    const r = runScript('scripts/restore.sh', [file], baseEnv(), dir);
    expect(r.status).not.toBe(0);
    expect(r.stdout + r.stderr).toContain('RESTORE_CONFIRM_TARGET');
  });

  it('restore-test.sh falha no stage checksum com sidecar divergente', () => {
    const dir = makeTempDir();
    const file = writeDump(dir, 'bad');
    const resultPath = join(dir, 'DRILL.json');
    const r = runScript(
      'scripts/db/restore-test.sh',
      [],
      baseEnv({
        BACKUP_FILE: toBashPath(file),
        BACKUP_DEST_DIR: toBashPath(dir),
        DRILL_RESULT_PATH: toBashPath(resultPath),
      }),
      dir,
    );
    expect(r.status).toBe(1);
    const result = JSON.parse(readFileSync(resultPath, 'utf8'));
    expect(result.status).toBe('failed');
    expect(result.stage).toBe('checksum');
  });
});
