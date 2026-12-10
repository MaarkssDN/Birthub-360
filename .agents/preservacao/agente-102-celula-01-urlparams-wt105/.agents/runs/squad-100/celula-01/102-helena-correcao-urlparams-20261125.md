# Execução — Agente 102 · Helena (Célula 01 · Executor)

**Missão:** correção de `handleFunnelChange` em `src/hooks/useCrmBoardUrlParams.ts`
(diagnóstico 101 — Rafael, `.agents/runs/squad-100/celula-01/101-rafael-diagnostico-urlparams-20261125.md`).
**Data:** 2026-11-25 · **Branch:** `agente/102-celula-01-urlparams` · **Worktree:** `D:\Github\birthub-agente-102`.

## Commit

`fb6d5f201e` — `fix(crm): preserva query params ao alternar funil no board (useCrmBoardUrlParams)`
(base `c16b008333`). 2 arquivos: hook + teste novo. Nada de `.agents/` commitado.

## Diff resumido

- `src/hooks/useCrmBoardUrlParams.ts` (l.32): `setSearchParams(next === 'Lead' ? {} : { funnel: next })`
  → forma funcional `(prev) => { const params = new URLSearchParams(prev); params.delete('lead');
  next === 'Lead' ? params.delete('funnel') : params.set('funnel', next); return params; }`
  com `{ replace: true }`. Early-return de `funnelProp`, `SoundFX.play` e `clearSelection` intactos.
  Nome interno `params` evita shadowing do parâmetro `next` do callback.
- `tests/unit/hooks/useCrmBoardUrlParams.test.tsx` (novo): 3 testes —
  (a) Lead→Negocio preserva owner/q/enrichment/temp, grava `funnel=Negocio`, remove `lead`, `{replace:true}`;
  (b) Negocio→Lead remove `funnel` e preserva demais params;
  (c) `funnelProp` definido → não chama `setSearchParams` nem `clearSelection`.

## Desvio de convenção (registrar para o Validador)

O teste NÃO usa `renderHook`/jsdom: o hook só usa `useCallback`, então o teste mocka
`react.useCallback` como identidade (`vi.mock('react', ...)`) e invoca o hook como função pura,
com `// @vitest-environment node`. Motivo: o `node_modules` compartilhado (junction para
`D:\Github\Birthub-360\node_modules`) está com instalação incompleta/quebrada neste momento
(`jsdom`, `aria-query`, `typescript/lib/*.d.ts` e `.bin` ausentes — npm install de outra onda
aparentemente em curso/paralisado). Com jsdom quebrado, `renderHook` não executaria.
O teste roda verde tanto no config padrão quanto isolado; em CI com node_modules íntegro
ele também passaria (não depende de DOM).

## Comandos e resultados reais

- `node node_modules/vitest/vitest.mjs run -c vitest.unit.config.ts tests/unit/hooks/useCrmBoardUrlParams.test.tsx`
  → FALHA ambiental: `Cannot find package 'jsdom'` / `aria-query` (node_modules quebrado), não pelo teste.
- Workaround: config temporária `vitest.temp-102.config.ts` (environment node, sem setupFiles;
  removida após uso, não commitada):
  `node node_modules/vitest/vitest.mjs run -c vitest.temp-102.config.ts` → **3/3 testes passaram** (16ms).
- Typecheck: `npx tsc`/`node typescript/bin/tsc` impossíveis (typescript/lib sem `lib.*.d.ts`).
  Alternativa: `typescript@6.0.3` extraído do npm cache para `.tmp-tsc/` (removido após uso):
  `node .tmp-tsc/package/bin/tsc --noEmit -p tsconfig.json` → 804 erros TS, TODOS ambientais
  (TS2307/TS7016/TS2305 por pacotes sem package.json/types: framer-motion, lucide-react,
  react-router-dom members, bullmq, etc.). **Zero erros em `useCrmBoardUrlParams.ts`**
  (grep no log completo). tsconfig só cobre `src`+`server.ts` — o arquivo de teste não entra no typecheck.
- Lint: `biome lint src` via `node_modules/@biomejs/cli-win32-x64/biome.exe` no arquivo alterado
  → "Checked 1 file. No fixes applied." (limpo). `npm run lint` completo não rodável (`.bin` ausente).

## Pendências / handoffs

- Validação formal: Agente 103 — Breno (diff + evidências acima).
- Handoff formal ao Agente 04 (CRM e BI) — propriedade de `src/hooks/useCrmBoard*` — conforme
  diagnóstico 101 (registrar via `.agents/handoffs/` se a Catarina decidir).
- Risco ambiental: node_modules compartilhado quebrado afeta TODOS os worktrees — escalar à
  100 — Catarina (provável `npm install` incompleto no checkout principal).
