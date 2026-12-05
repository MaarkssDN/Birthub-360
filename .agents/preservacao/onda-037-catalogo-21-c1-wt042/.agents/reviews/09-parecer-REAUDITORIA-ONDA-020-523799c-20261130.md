# Parecer 09 — REAUDITORIA · ONDA-020 security-gate fail-open (94-Tess)

- MISSÃO: AGENTE-09-20261130-REAUDITORIA
- Objeto: `523799c55dde7a3aa4559b44a184c32b6b8f4341` (parent `213562c95b`)
- Branch: `onda-020/*` (fix fail-open em `scripts/ci/security-gate.mjs`)
- Auditor: 09-Silas · Data: 2026-11-30
- Worktree: `D:\Github\Birthub-360-worktrees\audit-09-213562c` (detached HEAD no SHA exato)

## Veredito: REPROVADO — fix fail-open VERIFICADO e funcionalmente correto, mas a árvore da ref continua reprovando em `format:check` (20 arquivos, herdados do conteúdo da branch)

## Evidências — correção do fail-open (APROVADA em substância)

Diff (`213562c95b..523799c55d`): só `scripts/ci/security-gate.mjs`, +6/−2:
- `rmSync(REPORT_PATH, { force: true })` antes de spawnar o Vitest (apaga relatório antigo);
- `if (run.status !== 0) fail('Vitest saiu com código ...')` — fail-closed;
- `failures.length > 0 → exit 1` no veredito final (conferido no tail do script).

### Execução real (caminho feliz)
`node scripts/ci/security-gate.mjs` no worktree do SHA:
- inventário OK (3 arquivos, 40 casos); Vitest real: **3/3 arquivos, 40/40 testes PASS**;
- saída: `[security-gate] APROVADO — 40/40 casos executados` → **exit 0**. Duração ~21s.

### Sonda 1 — fail-open original (relatório "success" + exit != 0)
Stub `npx` (`.audit-probe/npx.cmd` → `stub.cjs`, temporário e não commitado) que **escreve
relatório JSON válido com 40/40 passed e `success:true` e sai com código 1**:
- Resultado: `[security-gate] FALHA: Vitest saiu com código 1` → **REPROVADO, exit 1**.
- Antes do fix, esse cenário passaria (JSON válido ignorando exit code). **Falha reproduzida → corrigida.**

### Sonda 2 — crash sem relatório + relatório velho
Stub que sai com código 3 sem escrever relatório, com `vitest-report.json` pré-existente:
- `rmSync` apagou o relatório antigo (após a execução o diretório só tinha `security-gate-summary.json`);
- Gate falhou em duplicidade: `Vitest saiu com código 3` + `não produziu relatório JSON` → **exit 1**.

### Gitleaks
`gitleaks git --log-opts="213562c95b..523799c55d"`: 1 commit, ~502 bytes, **no leaks**.

## Evidências — motivo da reprovação

`npx biome format src` no SHA (biome **2.6.8**, versão do próprio `package.json`/`package-lock`
da branch — `^2.6.8`, não é divergência de toolchain):
- **exit 1 — 20 arquivos fora do formato**: `src/App.tsx` e a família `src/components/{charts,kpi,onboarding,states,ui}/v2/*`, `motion/Reveal.tsx`.
- O commit auditado NÃO introduziu isso (só tocou `scripts/`), mas o range da onda
  (`95db5dbd59..523799c55d`) traz 336 arquivos de `src/` — os componentes v2 entraram pelo
  conteúdo mergeado da branch e nunca passaram por `biome format`.
- Sanidade cruzada: biome 2.5.14 (de outra worktree) também reprova os mesmos arquivos
  (ex.: `Button.tsx` aspas duplas→simples) — não é artefato de versão.
- Observação: `biome.json` tem `$schema` 2.5.11 vs CLI 2.6.8 — apenas warning de schema,
  não afeta o veredito.

## Pendências (dono sugerido)

- **94-Tess / 00-Astra**: rodar `npx biome format --write src` (biome 2.6.8 da própria branch)
  nos 20 arquivos ou rebasear a branch sobre base já formatada; re-submeter para reauditoria.
  O fix fail-open em si não precisa de nova alteração.
