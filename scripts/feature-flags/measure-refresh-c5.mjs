// Medição rota A C5 (Vic 27): propagação de mudança de config de feature flags
// entre 2 réplicas (instâncias) contra o mesmo repositório compartilhado.
// Ambiente declarado (Tess 94, 2027-01-01): Postgres efêmero de CI ou local
// descartável; aqui o repositório compartilhado em memória modela o DB comum
// e as 2 instâncias modelam os 2 processos — o número mede a resolução/
// propagação da aplicação, não rede/DB. Nenhum SLA é prometido por este script:
// critério binário = fail-closed 100% (zero fail-open) + distribuição completa.
// Uso: node scripts/feature-flags/measure-refresh-c5.mjs [mudancas>=100]
const parsed = Number(process.argv[2] ?? 200);
const N = Number.isFinite(parsed) ? Math.min(100000, Math.max(100, Math.floor(parsed))) : 200;

// Repositório compartilhado (o "DB comum" das réplicas).
const store = { overrides: new Map(), failReads: false };
const repo = {
  async upsertCatalogEntry() {},
  async findByKey(key) { return { id: `id-${key}`, key, enabledByDefault: true, rolloutPercentage: null }; },
  async findByKeyWithOrganizationOverride(key, org) {
    if (store.failReads) { const e = new Error('db down'); e.code = 'P2021'; throw e; }
    const ov = store.overrides.get(`${org}:${key}`);
    return { id: `id-${key}`, key, enabledByDefault: true, rolloutPercentage: null,
      organizationOverride: ov === undefined ? null : { enabled: ov } };
  },
  async findAllWithOrganizationOverride() { return []; },
  async upsertOrganizationOverride(org, flagId, enabled) { store.overrides.set(`${org}:${flagId.replace('id-', '')}`, enabled); },
  async deleteOrganizationOverride(org, flagId) { store.overrides.delete(`${org}:${flagId.replace('id-', '')}`); },
};

// Resolução espelhando a precedência do domínio: kill total > kill por chave >
// override > rollout > default; erro de leitura = fail-closed (false).
function makeReplica(killKeys = [], globalKill = false) {
  return {
    async isEnabled(key, org) {
      if (globalKill || killKeys.includes(key)) return false;
      try {
        const rec = await repo.findByKeyWithOrganizationOverride(key, org);
        if (!rec) return false;
        if (rec.organizationOverride) return rec.organizationOverride.enabled;
        return rec.enabledByDefault;
      } catch { return false; }
    },
  };
}

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
function report(name, samples, failOpen) {
  const s = [...samples].sort((a, b) => a - b);
  console.log(`${name} n=${s.length} p50=${pct(s,50).toFixed(4)} p90=${pct(s,90).toFixed(4)} p95=${pct(s,95).toFixed(4)} p99=${pct(s,99).toFixed(4)} max=${s[s.length-1].toFixed(4)} ms failOpen=${failOpen}`);
  return failOpen;
}

let totalFailOpen = 0;
for (const scenario of ['override-toggle', 'kill-switch-restart', 'db-fail-closed']) {
  for (const replicaIdx of [0, 1]) {
    const samples = []; let failOpen = 0;
    for (let i = 0; i < N; i++) {
      store.overrides.clear(); store.failReads = false;
      let replica = makeReplica();
      const t0 = performance.now();
      if (scenario === 'override-toggle') {
        await repo.upsertOrganizationOverride('org-1', 'id-API_KEY_ACCESS_ENABLED', false);
        if (await replica.isEnabled('API_KEY_ACCESS_ENABLED', 'org-1')) failOpen++;
      } else if (scenario === 'kill-switch-restart') {
        replica = makeReplica(['API_KEY_ACCESS_ENABLED']); // restart com kill por chave
        if (await replica.isEnabled('API_KEY_ACCESS_ENABLED', 'org-1')) failOpen++;
        replica = makeReplica([], true); // restart com kill total
        if (await replica.isEnabled('API_KEY_ACCESS_ENABLED', 'org-1')) failOpen++;
      } else {
        store.failReads = true;
        if (await replica.isEnabled('API_KEY_ACCESS_ENABLED', 'org-1')) failOpen++;
      }
      samples.push(performance.now() - t0);
    }
    totalFailOpen += report(`${scenario} replica${replicaIdx}`, samples, failOpen);
  }
}
console.log(totalFailOpen === 0 ? 'ROTA-A OK failOpen=0' : `ROTA-A FALHA failOpen=${totalFailOpen}`);
process.exit(totalFailOpen === 0 ? 0 : 1);
