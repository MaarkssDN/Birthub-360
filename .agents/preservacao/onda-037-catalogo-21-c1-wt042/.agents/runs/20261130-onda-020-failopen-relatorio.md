# Relatório — ONDA-020-FAILOPEN · Correção do fail-open do Security Gate

Agente / Onda / Branch: 94 — Tess · ONDA-020 (rodada de correção) · `chore/onda-020-security-suite-failopen` (local, sem push)
Runtime executor: Claude Code desktop (Opus 5.5)
Base: `213562c95b454a6ec550b4c6c2715990cfb87735` · **Commit de correção: `523799c55dde7a3aa4559b44a184c32b6b8f4341`**
Worktree: `D:\Github\Birthub-360-worktrees\onda-020-failopen` (nova; as worktrees locked da 020 não foram usadas)
Lock: `.agents/MISSAO_ATIVA-ONDA-020-FAILOPEN.md` (ENCERRADA)
Origem: parecer REPROVADO `.agents/reviews/09-parecer-ONDA-020-P2-213562c-20261130.md` (A1 obrigatório, A2 opcional incluído)

## Suposições feitas
- Escopo restrito a `scripts/ci/security-gate.mjs`; A3–A5 do parecer ficam fora (não bloqueiam).
- Prova automatizada em teste não foi criada: um teste novo em `tests/security/` quebraria o inventário (arquivo extra) e fora dele sairia do escopo autorizado. Prova manual documentada abaixo, com script de sonda reproduzível.

## Plano executado
| Etapa | Critério | Resultado |
|---|---|---|
| Lock + worktree nova + `npm ci` (2308 pacotes) | health APROVADO | `worktree-health.sh … 213562c95b` → **APROVADO** (11 PASS) |
| Reproduzir fail-open | gate aprova com erro não tratado | **REPRODUZIDO** (exit 0, APPROVED) |
| Corrigir | mínimo de linhas | +6/−2 em 1 arquivo |
| Sonda pós-correção | gate reprova | **exit 1, REJECTED** |
| Verde sem sonda | 40/40, exit 0 | **OK** |
| Relatório antigo | não reaproveitado | **OK** |
| tsc / lint / format:check | verdes ou PRÉ-EXISTENTE | tsc 0, lint 0, format:check 1 (PRÉ-EXISTENTE) |

## Correção (diff)
```diff
-import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
+import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
 mkdirSync(REPORT_DIR, { recursive: true });
+rmSync(REPORT_PATH, { force: true });
 ...
 if (run.stderr) process.stderr.write(run.stderr);
+if (run.status !== 0) fail(`Vitest saiu com código ${run.status} (signal=${run.signal ?? 'none'}) — erro não tratado ou falha da suíte`);
```
+ item 6 no comentário de cabeçalho (contrato fail-closed). `status === null` (morte por sinal ou spawn falho) também reprova.

## Sonda (idêntica à do parecer)
Acrescenta ao fim de `tests/security/crossTenantIsolation.test.ts`:
`setTimeout(() => { throw new Error("probe-09-unhandled"); }, 0);` → `npm run security:gate` → `git checkout -- <arquivo>`. Status limpo verificado após cada sonda.

### ANTES (213562c95b)
```
      Tests  40 passed (40)
     Errors  1 error
⎯⎯⎯⎯⎯⎯ Unhandled Errors ⎯⎯⎯⎯⎯⎯
[security-gate] APROVADO — 40/40 casos executados, 0 falhas, 0 skips injustificados
exit do gate: 0 · summary: "vitestExit": 1, "verdict": "APPROVED", "failures": []
```
### DEPOIS (523799c55d)
```
      Tests  40 passed (40)
     Errors  1 error
[security-gate] FALHA: Vitest saiu com código 1 (signal=none) — erro não tratado ou falha da suíte
[security-gate] REPROVADO — 1 problema(s). Relatório: reports\security-gate\vitest-report.json
exit do gate: 1 · summary: "vitestExit": 1, "verdict": "REJECTED"
```
### Sem sonda (pós-correção)
- `npm run test:security` → exit 0 · `Test Files 3 passed (3)` · `Tests 40 passed (40)`
- `npm run security:gate` → exit 0 · `[security-gate] APROVADO — 40/40 casos executados, 0 falhas, 0 skips injustificados`

### A2 — relatório antigo
Gravado `vitest-report.json` falso (40 testes, 0 falhas); gate executado com `PATH=/nonexistent` (npx indisponível) → exit 1:
`FALHA: Vitest saiu com código 1` + `FALHA: Vitest não produziu relatório JSON` → `REPROVADO`; após a execução só resta `security-gate-summary.json` (relatório falso apagado).

## Comandos e gates
- `npx tsc --noEmit` → exit 0
- `npm run lint` (`biome lint src`) → exit 0 (warnings pré-existentes, 0 erros)
- `npm run format:check` (`biome format src`, biome 2.6.8 do lockfile) → exit 1, **27 erros, todos em `src/`, nenhum tocado** → **PRÉ-EXISTENTE** (o mesmo resultado do parecer 09 sobre o pai). Não corrigido (fora do escopo).
- `scripts/` não é coberto por `lint`/`format:check`. O arquivo base já não seguia o formato biome (linhas longas); a correção segue o estilo existente.

## Arquivos alterados
- `scripts/ci/security-gate.mjs` (único no commit; `git add -- <caminho>`)
- Fora do commit: este relatório e o lock (repositório principal, governança).

## Problemas fora do escopo / Pendências / Riscos
- A3 (allowlist por path de `.env.test.example`), A4 (rotação PEND-132), A5 (run real no GitHub Actions) — inalterados, não bloqueiam segundo o parecer.
- O commit é LOCAL: sem push, merge ou deploy (NO-GO global). Para valer no CI precisa ser incorporado à `chore/onda-020-security-suite` / candidata por decisão do 00 + humano.
- Reauditoria do Agente 09 exigida para `523799c55dde7a3aa4559b44a184c32b6b8f4341`.

## Handoffs abertos
Nenhum.

## Aprendizados reutilizáveis
- O JSON reporter do Vitest marca `success: true` e `numFailedTests: 0` mesmo com *Unhandled Errors*; gates que leem só o JSON precisam também checar o exit code.
- Com `core.autocrlf=true`, `biome format` no arquivo de trabalho acusa o arquivo inteiro (CRLF); validar via conteúdo normalizado em LF.
