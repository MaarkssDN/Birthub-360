# RELATÓRIO — Agente 09 (Silas) · Lote de pareceres P2 + ONDA-037 + ONDA-021 transplante + PEND-171

- Agente / Onda / Missão: 09 — Silas · AUDITORIA · `AGENTE-09-20261130-PARECERES-P2`
- Runtime auditor: Claude Code (desktop), sessão própria, distinta das sessões autoras
- Data: 2026-11-30 (~15:50–17:30 -03:00)
- Lock: `.agents/MISSAO_ATIVA-AGENTE-09-20261130-PARECERES-P2.md` → ENCERRADA
- Fontes: `.agents/handoffs/00-para-09-pareceres-p2.md`, `.agents/handoffs/00-para-09-auditoria-saneamento-v5.md` (item 1)
- Regime respeitado: escrita só em `.agents/reviews/`, `.agents/runs/` e no próprio lock. Nenhum código corrigido, nenhum commit, merge, push, deploy, porte, reset, clean, stash, prune ou gc. Nenhum lock removido. Checkout principal e worktree do 00 intocados.

## Tabela SHA → decisão

| # | Onda | SHA auditado | Decisão | Motivo principal | Parecer |
|---|---|---|---|---|---|
| 1 | ONDA-018-P2 ≡ ONDA-003 | `0856385a34` ≡ `32a3b99ff7` (tree `290409559b…` nas duas) | **APROVADO** | só formatação (tokens equivalentes); biome 2.6.8 `format src` verde; 57/57 | `.agents/reviews/09-parecer-ONDA-018-P2-0856385-20261130.md` |
| 2 | ONDA-020-P2 | `213562c95b` | **REPROVADO** | gate fail-open **comprovado por sonda**: Vitest sai com 1 (erro não tratado) e o gate aprova; correção de 1 linha (`run.status !== 0`) | `.agents/reviews/09-parecer-ONDA-020-P2-213562c-20261130.md` |
| 3 | ONDA-022-P2 | `4cd9304c04` | **REPROVADO** | conteúdo correto (port byte-idêntico, 272/272, tsc verde), mas `format:check` vermelho na árvore por 2 arquivos do pai `0ad803184c` | `.agents/reviews/09-parecer-ONDA-022-P2-4cd9304-20261130.md` |
| 4 | ONDA-023-P2 | `9d35263967` | **REPROVADO** | 146/146 e tsc verdes, mas a própria onda deixa `format:check` vermelho em `dealClosure.test.ts` | `.agents/reviews/09-parecer-ONDA-023-P2-9d35263-20261130.md` |
| 5 | ONDA-037 | `4a0c45071a` | **REPROVADO** | `format:check` vermelho em `SetupWizard.tsx`; drift de status doc×código; doc se declara "Oficial"/auditado; escrita em arquivo de outro dono, fora de worktree, sem autorização registrada | `.agents/reviews/09-parecer-ONDA-037-4a0c450-20261130.md` |
| 6 | ONDA-021-P2 transplante | `145f97c457` | **REPROVADO** | transplante fiel (17/17 hashes), 913/913, tsc verde; `format:check` vermelho por 9 arquivos do pai `ecacbde607` (mesmo critério da 022) | `.agents/reviews/09-parecer-ONDA-021-P2-145f97c-20261130.md` |
| 7 | PEND-171 | `941f98a09c` | **REPROVADO** | 221/221 e tipos do entregável limpos, mas 2 arquivos novos do entregável fora do formato; worker não registrado (PEND-171 não fecha); exceção de runtime (autor também em Claude Code) a registrar pelo humano | `.agents/reviews/09-parecer-PEND-171-941f98a-20261130.md` |

Nenhum parecer autoriza publicação, merge ou push. Cada ref da ONDA-036 ainda exige Gitleaks, análise de PII e autorização individual do humano.

## Como foi verificado
- Estático: `git show/diff/rev-parse` sobre os SHAs, leitura integral dos diffs, comparação de blobs (`git rev-parse <sha>:<path>`), normalização de tokens para provar mudança só de formato (018), conferência dos 17 hashes do manifesto do transplante 021 contra os blobs commitados (17/17).
- Segredos: Gitleaks 8.30.1 (`gitleaks git --log-opts=<range>`), duas vezes por SHA: com o `.gitleaks.toml` do próprio SHA e com as regras default sem allowlist. **Todos: no leaks found.**
- Dinâmico: uma worktree nova em detached HEAD por SHA em `D:\Github\Birthub-360-worktrees\audit-09-<sha7>`, `npm ci` próprio, `worktree-health.sh` APROVADO antes de rodar qualquer teste.
  - Incidente: a 1ª rodada de `npm ci` em paralelo (5 worktrees) estourou memória (exit 134, OOM). Ambiente considerado inválido e descartado; reinstalado em série. Nenhum resultado foi tirado do ambiente quebrado.
- Sonda ONDA-020: arquivo de teste alterado temporariamente **na worktree descartável do auditor** e restaurado com `git checkout --` (status limpo verificado). Nenhum objeto auditado foi alterado.

## Achado transversal (afeta várias refs)
- **Padrão do lote: `format:check` não foi rodado (ou não sobre a árvore inteira) por nenhum executor de 020–037/021/171**, e é justamente o step que derruba o PR #549. 5 das 6 reprovações são por formato; todas se resolvem com `biome format --write` em poucos arquivos.
- `src/features/crm/application/LeadUseCases.ts` está fora do formato na base comum `2f7feeaa2c` → `format:check` fica vermelho em **toda** ref construída sobre ela (022, 023, 037, 021), independentemente das ondas.
- `ecacbde607` (ONDA-035 integrações, aprovado em 29/11) deixa 9 arquivos fora do formato — mesmo problema de `0ad803184c`. PRÉ-EXISTENTE; precisa de dono e de um commit de formatação antes de qualquer publicação dessas refs. Handoff sugerido: 00 → dono de `src/features/crm/**` (Squad 40).
- `0ad803184c` (ONDA-035, já aprovado com ressalvas em 29/11) **quebra o `tsc` sozinho** (importa `businessWindow`, ausente) e deixa 2 arquivos fora do formato. O parecer da 035 não registrou isso. Não publicar `0ad803184c` sem `4cd9304c04` + formatação.
- Parecer de 29/11 sobre `213562c95b` (APROVADO COM RESSALVAS) foi **substituído** por este, com evidência nova (sonda). Registrado conforme AGENTS.md §35.

## Correções que destravam (todas pequenas; nenhuma feita pelo auditor)
| Ref | Correção | Dono sugerido |
|---|---|---|
| ONDA-020 | `scripts/ci/security-gate.mjs`: falhar se `run.status !== 0`; apagar o relatório antigo antes de rodar | executor ONDA-020 / 94-Tess |
| ONDA-022 | `biome format --write` em `whatsapp.service.ts` e `whatsapp.service.send.test.ts` | executor ONDA-022 (dono 56/69) |
| ONDA-023 | `biome format --write` em `src/features/cadence/__tests__/dealClosure.test.ts` | executor ONDA-023 (03-Nina) |
| ONDA-037 | formatação de `SetupWizard.tsx`; alinhar status doc×código; tirar "Oficial"/"Auditor" do doc; autorização humana + dono 21-Zara | 00 + 21-Zara |
| Base `2f7feeaa2c` | `biome format --write` em `LeadUseCases.ts` | 00 decide (Squad 40) |
| ONDA-021 | `biome format --write` nos 9 arquivos herdados de `ecacbde607` | executor ONDA-021 (50-Atlas) |
| PEND-171 | `biome format --write` em `bitrixDriftScan.worker.ts` e `driftScan.test.ts`; depois registrar o worker num entrypoint (sobre `145f97c457`) | 59-Ruy; registro: dono a definir pelo 00 (23-Pina) |

Observação de método: o `format:check` foi medido com a versão do biome fixada no lockfile de cada SHA (2.6.8 em 018/020; 2.5.14 nas refs sobre `2f7feeaa2c` e `ae395c348e`), que é a que o CI instala via `npm ci` para aquela ref. Se essas refs forem integradas numa linha com outro lockfile, o resultado precisa ser medido de novo.

## Pendências / riscos
- Integrações não executadas por falta de Postgres isolado: `api-keys-tenant-isolation` (023), `onda03EndToEndFlow` (021), perna real do PEND-138 (022).
- Stryker (023) não reexecutado pelo auditor.
- Worktrees de auditoria `D:\Github\Birthub-360-worktrees\audit-09-*` (7) permanecem para reuso na reauditoria; remoção é decisão do 00/humano.
- Rotação das 3 credenciais de `.env.codespace @f0b25e3c3b` (PEND-132) segue sem evidência.
