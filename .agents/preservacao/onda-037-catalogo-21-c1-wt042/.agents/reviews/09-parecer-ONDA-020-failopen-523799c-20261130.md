# PARECER 09-SILAS — ONDA-020 · Correção do fail-open do Security Gate (reauditoria)

Auditor (Agente 09): Silas — auditor independente; não é autor de nenhum arquivo auditado.
Runtime da Auditoria: Claude Code (desktop), sessão própria do Agente 09.
Agente Avaliado (ID): 94-Tess (correção); conteúdo da suíte: executor ONDA-020 (Devin).
Runtime do Avaliado: Claude Code desktop (Opus 5.5) — **mesmo tipo de runtime do auditor** (sessões distintas). A correção é de 8 linhas; a exceção de runtime precisa de registro humano para valer como gate (prompt do 09: "se indisponível, o orquestrador humano pode aprovar e documentar a exceção").
Onda/Branch: ONDA-020 · `chore/onda-020-security-suite-failopen` (local).
Hash/Commit Auditado: `523799c55dde7a3aa4559b44a184c32b6b8f4341` (pai `213562c95b`). Qualquer alteração pós este hash invalida o review.
Data: 2026-11-30 · Missão: AGENTE-09-20261130-REAUDITORIA · Origem: parecer REPROVADO `09-parecer-ONDA-020-P2-213562c-20261130.md` (A1 obrigatório, A2 opcional) · Relatório: `.agents/runs/20261130-onda-020-failopen-relatorio.md`.

## Escopo do diff (`git show --stat 523799c55d`)
1 arquivo, `scripts/ci/security-gate.mjs` (+6/−2): import de `rmSync`; `rmSync(REPORT_PATH, { force: true })` antes do Vitest; `if (run.status !== 0) fail(...)` logo após a execução; item 6 no cabeçalho.

## Verificações de Gate
- [x] P1-P4 — mínimo necessário; nada fora do script.
- [x] Propriedade — script da própria ONDA-020, corrigido pelo dono de CI (94-Tess) por despacho do 00.
- [x] Segurança — o gate fica de fato fail-closed (ver sonda); nenhum scanner desativado.
- [x] Evidências — verificação independente abaixo.

## Verificação independente executada pelo auditor
Ambiente: worktree do auditor `D:\Github\Birthub-360-worktrees\audit-09-213562c` movida para `523799c55d` em detached HEAD (mesmo `package-lock.json` do pai → `node_modules` válido), status limpo antes, `worktree-health.sh` → **APROVADO**.

| Verificação | Método | Resultado |
|---|---|---|
| Leitura do diff | `git show 523799c55d` | `status === null` (morte por sinal/spawn falho) também cai em `!== 0` → reprova; `fail()` acumula e o veredito final sai com exit 1 |
| Verde sem sonda | `npm run security:gate` | **40/40, APROVADO, exit 0** |
| **Sonda A1 (a mesma do parecer anterior)** | `setTimeout(() => { throw new Error('probe-09-unhandled') }, 0)` no fim de `crossTenantIsolation.test.ts`, gate, depois `git checkout --` e status limpo (0 linhas) | Vitest `Tests 40 passed`, `Errors 1 error`; gate: **`FALHA: Vitest saiu com código 1` → exit 1**; resumo `vitestExit: 1`, **`verdict: REJECTED`** (antes da correção: APPROVED, exit 0) |
| Sonda A2 (relatório antigo) | gravado `vitest-report.json` falso (40 testes, 0 falhas); gate rodado com `PATH=/nonexistent` (Vitest não roda) | **exit 1, REPROVADO** com as duas falhas ("código 1" e "não produziu relatório JSON"); o relatório falso foi apagado (só resta o summary) |
| Gate verde depois das sondas | `npm run security:gate` | exit 0 |
| Typecheck | `tsc --noEmit` | exit 0 |
| Lint | `npx biome lint src` | exit 0 |
| `format:check` (biome 2.6.8 do lockfile) | `npx biome format src` | exit 1 — **27 arquivos, os mesmos do parecer anterior, todos em `src/`, nenhum tocado pela ONDA-020** (herdados do pai `9dbb4445c9`) → **PRÉ-EXISTENTE**; `scripts/` não está no escopo do `format:check` |
| Segredos | Gitleaks 8.30.1 `523799c55d^..523799c55d` | **no leaks found** |

## Achados e Pendências
| # | Classe | Achado |
|---|---|---|
| — | A1 e A2 do parecer anterior | **Fechados**, com sonda reproduzida pelo auditor. |
| R1 | PRÉ-EXISTENTE (fora do delta) | `format:check` vermelho por 27 arquivos herdados de `9dbb4445c9` (Design V2 etc.). Não reprova a ONDA-020 (mesmo critério aplicado a `LeadUseCases.ts` na rodada anterior), mas o step continuará vermelho no CI desta ref até alguém formatar esses arquivos. |
| R2 | Herdado (não bloqueia) | A3 (allowlist por path de `.env.test.example`), A4 (rotação PEND-132) e A5 (run real no GitHub Actions) seguem abertos. |
| R3 | Processo | Exceção de runtime (autor e auditor em Claude Code) a registrar pelo humano. |
| R4 | Publicação | O commit está numa branch nova local; para valer no CI precisa ser incorporado a `chore/onda-020-security-suite` / candidata por decisão do 00 + humano. |

## Decisão
**APROVADO** — válido exclusivamente para `523799c55dde7a3aa4559b44a184c32b6b8f4341`, condicionado ao registro humano da exceção de runtime (R3). Substitui o REPROVADO de `213562c95b` para a linha da ONDA-020 a partir deste SHA.
Este parecer não autoriza publicação: cada ref da 036 ainda exige Gitleaks, análise de PII e autorização individual do humano.
