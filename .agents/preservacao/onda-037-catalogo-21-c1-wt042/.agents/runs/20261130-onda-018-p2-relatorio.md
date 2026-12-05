# RELATÓRIO CONSOLIDADO — ONDA-018-P2 · PR #549 / Flake e Formato

- Sessão executante: devin-desktop-p2-onda-018 (Devin Desktop, subagente EXECUTOR, regime EXECUÇÃO)
- Data: 2026-11-30 (~13:36–14:10 -03:00)
- Lock: `.agents/MISSAO_ATIVA-ONDA-018-P2.md` → ENCERRADA ao final desta sessão
- Natureza desta sessão: **reconciliação + verificação**. O trabalho pesado já existia commitado (relatório P2 anterior, `RELATORIO-CONSOLIDADO-P2-ONDA-018.md`, SHA `0856385a34`). Esta sessão confirmou estado vivo, provou o gate de formato com repetibilidade e reconciliou a candidatura com a ONDA-003.

---

## 1. Sessão e Onda

- Onda: **ONDA-018** — Frente A — Estabilização do PR #549 (flake evaluate-redteam + format:check). P0.
- Continuação da sessão P2 anterior (relatório de 29/11 ~23:40). Nenhum trabalho concluído foi reiniciado.
- Coordenacão conceitual (sem escrita): ONDA-003 é dona da estabilização ampla do PR #549 e detém a candidata `32a3b99ff7` para o mesmo format:check; ONDA-020 detém a partição de workflows de segurança (nenhum arquivo dela foi tocado); ONDA-035/036 tratam de publicação de refs — esta sessão não publicou nada.

## 2. Matriz Tarefa / PEND / Owner

| Item | Owner | Estado Anterior → Posterior |
|---|---|---|
| PEND-111 — flake E2E evaluate-redteam | 04-Téo / onda 018 | EM_EXECUCAO_PARCIAL → **EM_EXECUCAO_PARCIAL** (causa raiz confirmada e corrigida em `a8e5d998c5`, já no head do PR; prova real em run 46272829531; protocolo ~15 runs pendente de pushes autorizados) |
| PEND-015 — PR #549 CI até verde | 94-Tess / onda | EM_EXECUCAO_PARCIAL → **EM_EXECUCAO_PARCIAL** (única falha de código — format:check — tem correção pronta e verificada; checks de infra SonarQube/Dependency Review não são defeito do diff; aguarda publicação via ONDA-036 + decisão humana) |
| PEND-133 — format:check vermelho (2 arquivos) | 94-Tess / onda 018 | CORRIGIDO LOCALMENTE → **CORRIGIDO E VERIFICADO COM REPETIBILIDADE** (3 execuções consecutivas de `biome format src` @2.6.8 = versão do CI: 2694 arquivos, 0 fixes; conteúdo idêntico à candidata da ONDA-003) |
| PEND-134 — steps env sem `if:` | 94-Tess / ONDA-016 | EM_EXECUCAO_PARCIAL → **EM_EXECUCAO_PARCIAL** (ci.yml saneado em `a8e5d998c5`; auditoria dos demais workflows permanece com ONDA-016 — fora do escopo desta sessão) |
| PEND-089 — CI/CD pipelines | 94-Tess | EM_EXECUCAO_PARCIAL → **EM_EXECUCAO_PARCIAL** (matriz de checks com causa raiz mantida; ver §5 do relatório P2 anterior) |
| T07 — auditoria independente (09-Silas) | 09-Silas | PENDENTE → **PENDENTE** (executor nunca audita o próprio código; SHA a auditar: `0856385a34` — ver §9) |
| Reconciliação 018×003 (novo achado desta sessão) | Agente 00 / ONDA-036 | — → **REGISTRADO** (ver §4) |

## 3. Estado Anterior → Posterior (resumo executivo)

Nada mudou de estado canônico nesta sessão: PR #549 segue OPEN/draft no mesmo head `a8e5d998c5`, sem novos pushes; os 5 checks FAIL são os mesmos já classificados (1 defeito de código corrigido localmente + 1 derivado + 3 infra/config). O que esta sessão **acrescentou**: prova local repetível do format:check verde e a constatação formal de que a candidata da 018 é **tree-idêntica** à da ONDA-003.

## 4. Branch / Worktree / SHAs / Manifesto

- Worktree exclusiva: `D:\Github\Birthub-360-worktrees\wt-onda-018-pr549` — limpa (`git status --porcelain` = 0), stash pré-existente `stash@{0}` preservado intocado.
- Branch: `onda-018/p2-pr549` @ `0856385a34156bab80225e6f2388672c929165e9` (base `a8e5d998c5` = head publicado do PR #549).
- **Manifesto do delta da onda sobre o PR head**: somente `0856385a34` — 2 arquivos de teste, +16/−25, formatação biome (zero mudança de asserções):
  - `src/features/voice-hub/components/design-system/index.primitives2.test.tsx`
  - `src/lib/voice-hub/services/workflowRuntimeService.deterministic.test.ts`
- Já publicado no head do PR (commit `a8e5d998c5`, autoria ONDA-036): `.github/workflows/ci.yml` (+5), `tests/e2e/commercial-v3-llm-stub.ts` (novo), `tests/e2e/e2e-server.ts`, `tests/e2e/commercial-v3-api-smoke.spec.ts`.
- **RECONCILIAÇÃO CANÔNICA (achado novo)**: `32a3b99ff7` (`onda-003/ci-format-cont-20261129`, item 2 da Tabela Única de Refs) e `0856385a34` (item 3, `onda-018/p2-pr549`) são **commits distintos com TREE IDÊNTICA `290409559b442cb2be9303a0d204818dcc61cad4`**, ambos filhos de `a8e5d998c5`. `git diff 32a3b99ff7 0856385a34` = vazio. Consequência: a correção do format:check está **duplicada** entre as candidatas; como a Tabela Única ordena 003-format → 018-pr549, publicar `32a3b99ff7` já resolve PEND-133 e torna `0856385a34` um no-op de conteúdo (diferem apenas em mensagem de commit/parent). **Recomendação ao Agente 00/ONDA-036**: deliberação por ref deve reconhecer a equivalência — uma única publicação basta; a ref da 018 pode ser marcada SUPERSEDED-equivalente ou publicada como no-op inócuo. Nenhuma ação de escrita tomada por esta sessão (publicação é exclusiva da ONDA-036).

## 5. Causa raiz confirmada de cada falha do PR #549 (SHA `a8e5d998c5`, run 46272829531)

| Check | Causa raiz | Classificação |
|---|---|---|
| application gate | Único step falho: `format:check` (biome format src, exit 1, 2 arquivos de teste). Todo o resto verde, incl. **E2E 164/164** com stub LLM ativo | DEFEITO REAL — correção verificada localmente; aguarda publicação |
| build (rollup) | Derivado: reprova por `dependency-review` + `application-gate` failure | DEFEITO DERIVADO |
| SonarQube | `Could not find the pullrequest with key '549'` — binding/registro de PR no SonarQube Cloud; quality gate em si PASSED; intermitente (mesmo branch passou em `19b7794f`) | INFRA |
| Dependency Review ×2 | `Dependency review is not supported on this repository` — Dependency graph/GHAS desabilitado; afeta todos os PRs | INFRA/CONFIG (ação humana/admin) |
| Demais 18 | SUCCESS/SKIP-by-design | OK |

**Prova do flake corrigido (run real, não rerun)**: em 46272829531 o `format:check` falhou às 14:31:11Z; o step `Ligar stub determinístico do LLM` (`if: !cancelled()`) executou às 15:10:07Z mesmo assim e o E2E rodou com `COMMERCIAL_V3_LLM_STUB=true` → 164/164 passed, incluindo `evaluate-redteam` do GESTOR. O modo de falha exato do flake (~50%) foi exercido e passou. Rerun aleatório NÃO foi usado como prova — a evidência é a execução forçada do caminho de falha.

## 6. Correções Reais Aplicadas nesta sessão

**Nenhuma alteração de código foi necessária ou feita.** A sessão foi de auditoria/verificação: o fix do flake já estava commitado e publicado (`a8e5d998c5`), e o fix do format:check já estava commitado localmente (`0856385a34`). Nenhum arquivo do repo foi modificado (worktree permanece limpa). Escritas apenas em `.agents/runs/` (checkpoint + este relatório), permitidas pelo lock.

## 7. Comandos / Testes / Evidências Sanitizados

Ambiente: Windows local, worktree `wt-onda-018-pr549`, Node v22.23.5. `node_modules` da worktree está **parcial** (npm ci anterior inconclusivo — ver §8); o biome foi executado a partir de instalação isolada `/tmp/biome266` com `@biomejs/biome@2.6.8` — **mesma versão do lockfile/CI**.

| Comando | Resultado |
|---|---|
| `gh pr view 549 --json headRefOid,state,isDraft` | OPEN, draft, head `a8e5d998c5` (inalterado desde o relatório anterior) |
| `gh pr checks 549` | 5 FAIL / 18 PASS / 2 SKIP — idêntico ao snapshot anterior (mesmo run 46272829531) |
| `git status --porcelain` | 0 entradas (worktree limpa) |
| `git diff 32a3b99ff7 0856385a34` | **vazio** — trees idênticas (`290409559b…`) |
| `git merge-base --is-ancestor a8e5d998c5 32a3b99ff7` | true — ambas as candidatas derivam do head do PR |
| `biome format <2 arquivos>` @2.6.8 | Checked 2 files — No fixes applied |
| `biome format src` @2.6.8 — **3 execuções consecutivas** | Checked **2694 files** (mesma contagem do CI) — **No fixes applied** em todas → `npm run format:check` ficará verde |
| `git show --stat a8e5d998c5` | 4 arquivos, +45/−1 (ci.yml, stub, e2e-server, spec) |

Evidência bruta: `D:\PRESERVACAO\...\ONDA-018\evidencias\p2-biome-format-src-0856385a34.log` (log do format:check completo) + logs de CI já arquivados em `evidencias/p2-ci-logs/` pela sessão anterior.

## 8. Falhas Não Resolvidas

1. **Publicação pendente**: `0856385a34` (ou equivalente `32a3b99ff7`) não está no head do PR — push exclusivo da ONDA-036 após auditoria 09 + Gitleaks + PII + deliberação por ref (Tabela Única §4 do 38-REGISTRO).
2. **Protocolo ~15 runs do E2E (DEC-01)**: pendente; requer pushes autorizados sucessivos. 1 run com o caminho de falha exercido já é evidência forte, mas o protocolo fundamentado não foi cumprido.
3. **SonarQube PR-binding** (`Could not find the pullrequest with key '549'`): infra/externo — handoff Squad 90/94 ou config SonarQube Cloud.
4. **Dependency Review "not supported"**: exige habilitar Dependency graph + GHAS no repo (admin humano) ou deliberação de tratamento do check.
5. **`build` (rollup)**: verde automaticamente quando os upstream resolverem.
6. **Auditoria independente 09-Silas**: PENDENTE (obrigatória antes de qualquer publicação).
7. **`node_modules` parcial na worktree**: vitest local dos 2 arquivos de teste não executado; mitigação — diff é exclusivamente formatação (sem mudança de asserções) e a suíte completa roda no CI pós-push. Recomendado `npm ci` quando a contenção de I/O baixar.
8. **vitest/E2E local**: não executados nesta sessão (sem node_modules íntegro; stack Docker não verificada) — evidência de CI real já existente cobre ambos.

## 9. Parecer Independente no SHA Final

**PENDENTE — Agente 09 (Silas).** SHA a auditar: `0856385a34156bab80225e6f2388672c929165e9` (delta vs `a8e5d998c5`: somente 2 arquivos de teste, +16/−25, formatação). Nota para o auditor: o conteúdo é **tree-idêntico** a `32a3b99ff7` (candidata da ONDA-003 já auditável separadamente) — a não-equivalência entre as refs é apenas de metadados (mensagem/parent). Atenção de domínio: os 2 arquivos são do voice-hub (60-Aurora/65-Lena); alteração cosmética sob PEND-133.

## 10. Riscos / Bloqueadores / Dependências / Próximos Passos

**Riscos**
- Duplicidade de candidatas (018×003) pode gerar confusão na deliberação de refs — mitigada por este registro; recomendo ao Agente 00 registrar a equivalência na Tabela Única.
- `node_modules` parcial pode induzir falso negativo em futuras sessões locais — sempre validar gates com a versão do lockfile (biome 2.6.8 ≠ 2.5.14 defasado).
- `index.lock`/`packed-refs.lock` transitórios do `.git` compartilhado entre worktrees (observado na sessão anterior; não bloqueou esta).

**Bloqueadores (fora desta sessão)**
- Push/publicação → ONDA-036 (após auditoria 09 + deliberação humana por ref).
- Dependency graph/GHAS + binding SonarQube → admin humano / Squad 90-94.
- Protocolo de N runs + decisão de merge do PR #549 → pós-push, humano + Agente 09.

**Próximos passos recomendados**
1. Agente 00: registrar equivalência `0856385a34` ≡ `32a3b99ff7` (tree `290409559b`) na Tabela Única de Refs; deliberação pode tratar como uma única entrega de format:check.
2. ONDA-036: publicar a ref aprovada no branch do PR #549 (fast-forward de `a8e5d998c5`); confirmar `application gate` verde (format:check + stub + E2E) no novo head.
3. Executar protocolo de ~15 runs fundamentado (DEC-01) — somente runs reais.
4. Agente 09: auditoria independente do delta final do PR.
5. Humano: decisão de integração do PR #549 (draft→ready; validação visual das telas — o diff do PR toca landing/auth em commits anteriores) + deliberação sobre checks de infra (SonarQube/Dependency Review).

## 11. Conformidade

- Proibições respeitadas: zero merge/push/force-push/reset/clean/prune/gc; zero reescrita de histórico; checkout principal `D:\Github\Birthub-360` não tocado (em uso por outra missão); nenhuma worktree alheia tocada; **nenhum arquivo de `.github/workflows` editado** (partição ONDA-020 preservada; o `ci.yml` do fix já estava commitado por `a8e5d998c5`); nenhum gate desativado; nenhum resultado simulado; nenhuma ref publicada (somente ONDA-036); evidências sanitizadas (sem segredos/PII).
- Escritas realizadas: `.agents/runs/20261130-onda-018-p2-1.md` (checkpoint), este relatório, evidência `p2-biome-format-src-0856385a34.log` na pasta de evidências da onda, e atualização do lock (status ENCERRADA). Nenhuma escrita no código de produção.
