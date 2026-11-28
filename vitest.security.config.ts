import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// ONDA-020 / DEC-03 / PEND-112: configuração oficial e dedicada da suíte
// tests/security/** (segurança cross-tenant, RBAC e vetores de penetração).
// Antes desta config a suíte estava dormente: vitest.config.ts (projeto
// Storybook) a incluía, mas nenhum script de package.json executa esse config —
// test:unit/test:integration usam configs próprias que não cobrem tests/security.
//
// Ambiente 'node' (não jsdom): os 3 arquivos da suíte são backend puro —
// supertest+express (commercialV3), AsyncLocalStorage e Prisma mockado
// (crossTenantIsolation), vetores de penetração simulados (rlsPenetration).
// Nenhum caso precisa de DOM, Postgres ou Redis reais.
//
// Isolamento: setupFiles reaproveita tests/mocks/setup.ts (DATABASE_URL dummy,
// chaves de cifragem determinísticas, MSW) — mesmo harness da suíte unitária,
// sem duplicar mocks. O gate 'Security Gate' (scripts/ci/security-gate.mjs)
// compara a execução contra tests/security/security-inventory.json.

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      clamscan: fileURLToPath(new URL('./tests/mocks/clamscan.ts', import.meta.url)),
      twilio: fileURLToPath(new URL('./tests/mocks/twilio.ts', import.meta.url)),
      crawlee: fileURLToPath(new URL('./tests/mocks/crawlee.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    globals: false,
    testTimeout: 15000,
    hookTimeout: 15000,
    setupFiles: ['./tests/mocks/setup.ts'],
    include: ['tests/security/**/*.test.ts'],
    // Sem parallelismo entre arquivos: a suíte é pequena (3 arquivos) e a ordem
    // determinística facilita a evidência individual por caso no relatório JSON.
    fileParallelism: false,
    reporters: ['default'],
  },
});
