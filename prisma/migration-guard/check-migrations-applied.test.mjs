import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { evaluateMigrations } from './check-migrations-applied.mjs';

const done = (migration_name) => ({ migration_name, finished_at: new Date(), rolled_back_at: null });

test('todas aplicadas -> ok', () => {
  const v = evaluateMigrations(['20260101_a', '20260102_b'], [done('20260101_a'), done('20260102_b')]);
  assert.equal(v.ok, true);
});

test('pendente -> fail-closed', () => {
  const v = evaluateMigrations(['20260101_a', '20260102_b'], [done('20260101_a')]);
  assert.equal(v.ok, false);
  assert.deepEqual(v.pending, ['20260102_b']);
});

test('iniciada e não concluída -> fail-closed', () => {
  const v = evaluateMigrations(['20260101_a'], [{ migration_name: '20260101_a', finished_at: null, rolled_back_at: null }]);
  assert.equal(v.ok, false);
  assert.deepEqual(v.failed, ['20260101_a']);
});

test('rolled back conta como pendente', () => {
  const v = evaluateMigrations(['20260101_a'], [{ migration_name: '20260101_a', finished_at: new Date(), rolled_back_at: new Date() }]);
  assert.equal(v.ok, false);
  assert.deepEqual(v.pending, ['20260101_a']);
});

test('histórico indisponível / sem migrações versionadas -> fail-closed', () => {
  assert.equal(evaluateMigrations(['20260101_a'], null).ok, false);
  assert.equal(evaluateMigrations([], []).ok, false);
});

test('banco à frente do código não bloqueia (rollback aditivo)', () => {
  const v = evaluateMigrations(['20260101_a'], [done('20260101_a'), done('20260103_c')]);
  assert.equal(v.ok, true);
  assert.deepEqual(v.unknownApplied, ['20260103_c']);
});

test('CLI sem DATABASE_URL sai != 0 (fail-closed) e não vaza segredo', () => {
  assert.throws(
    () => execFileSync(process.execPath, [new URL('./check-migrations-applied.mjs', import.meta.url).pathname],
      { env: { PATH: process.env.PATH }, encoding: 'utf8' }),
    (err) => err.status === 1 && /FALHA FECHADA/.test(err.stderr),
  );
});
