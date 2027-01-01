import { describe, it, expect } from 'vitest';
import { rolloutBucket } from '@/features/feature-flags/domain/rolloutBucket';

// Bucket de rollout percentual (fatia 2A): determinístico por flag+organização,
// stickiness entre processos e monotonicidade ao subir/baixar o percentual.

describe('rolloutBucket', () => {
  it('é determinístico: mesma flag + mesma organização = mesmo bucket', () => {
    const first = rolloutBucket('flag_rollout', 'org-1');
    for (let i = 0; i < 10; i += 1) {
      expect(rolloutBucket('flag_rollout', 'org-1')).toBe(first);
    }
  });

  it('retorna sempre inteiro entre 0 e 99', () => {
    for (let i = 0; i < 1000; i += 1) {
      const bucket = rolloutBucket('flag_rollout', `org-${i}`);
      expect(Number.isInteger(bucket)).toBe(true);
      expect(bucket).toBeGreaterThanOrEqual(0);
      expect(bucket).toBeLessThanOrEqual(99);
    }
  });

  it('distribui grosseiramente uniforme: a 10%, entre 5% e 15% de 1000 organizações dentro', () => {
    let inside = 0;
    for (let i = 0; i < 1000; i += 1) {
      if (rolloutBucket('flag_rollout', `org-${i}`) < 10) inside += 1;
    }
    expect(inside).toBeGreaterThanOrEqual(50);
    expect(inside).toBeLessThanOrEqual(150);
  });

  it('fronteiras: percentual 0 não inclui ninguém e 100 inclui todos', () => {
    for (let i = 0; i < 1000; i += 1) {
      const bucket = rolloutBucket('flag_rollout', `org-${i}`);
      expect(bucket < 0).toBe(false);
      expect(bucket < 100).toBe(true);
    }
  });

  it('chaves diferentes reembaralham: a mesma organização cai em buckets independentes por flag', () => {
    const buckets = new Set(
      ['flag_a', 'flag_b', 'flag_c', 'flag_d', 'flag_e'].map((key) =>
        rolloutBucket(key, 'org-1'),
      ),
    );
    expect(buckets.size).toBeGreaterThan(1);
  });
});
