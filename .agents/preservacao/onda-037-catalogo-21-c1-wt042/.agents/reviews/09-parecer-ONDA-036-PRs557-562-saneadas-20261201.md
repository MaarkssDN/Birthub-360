# PARECER 09-SILAS — ONDA-036 · Refs "saneadas" e PRs #557–#562 (base `onda-036/saneado-candidata-20261129` @ `3ac2307523`)

Auditor (Agente 09): Silas — sessão Claude Code (desktop).
Agente Avaliado (ID): executor da ONDA-036 (Devin/Antigravity), commits de supressão "chore(security): suprimir por fingerprint exato 2 FPs Gitleaks da ONDA-036"; ONDA-045: 99-Vito (via Devin).
Data: 2026-12-01 · Missão: `AGENTE-09-20261201-ONDA036-SANEADAS` · PRs consultados só em leitura (`gh pr view`).
Outros pareceres sobre os mesmos objetos (não são desta sessão):
- `09-parecer-PEND-171-3ef5d13-20261201.md` ("Silas" em runtime Antigravity);
- `09-parecer-ONDA-045-WAIVERS-7fca35c-20261201.md`.
Este parecer é independente deles.

## 1. O que é a base `3ac2307523`
| Fato | Evidência |
|---|---|
| `3ac2307523` = `ae395c348e` + **1 commit** | pai `ae395c348e`; `git diff --name-only ae395c348e 3ac2307523` = só `.gitleaksignore` |
| A base **não é a `main`** | merge-base com `origin/main` = `95db5dbd59`; 21 commits à frente da main e atrás dela em, por exemplo, M-P0-07 |
| Gates herdados de `ae395c348e` (medidos em rodadas anteriores) | `format:check` vermelho (9 arquivos); `tsc` 1 erro (`PrismaCalendarSchedulerPort.ts:75`); **`tests/unit/bootstrap/frontend.test.ts` 3/34 vermelho: sem o fix de segurança M-P0-07** (`2963a0d909`, `b96f3fd5d6`, `c286185c13`, todos só na `main`) |
| Os 6 PRs miram **esta base**, não a `main` | `gh pr view 557…562` → `base=onda-036/saneado-candidata-20261129` em todos |

## 2. O commit de supressão (o mesmo nas 5 refs saneadas e na base)
| Verificação | Resultado |
|---|---|
| Identidade | `git patch-id --stable` **igual** (`84012b3ca33d`) em `3ac2307523`, `3d703355a9`, `4adf56f030`, `662855f9d7` e `3ef5d1313f`; o mesmo commit também está em `onda-036/saneado-base-squad100` @ `e9fa87faa2` (fora deste escopo) |
| Escopo | cada ref saneada difere do SHA aprovado **só** em `.gitleaksignore` (+23 linhas): `90eec7a5a7→3d703355a9`, `99b28068eb→4adf56f030`, `465f2af6d6→662855f9d7`, `a3c425a5a5→3ef5d1313f`, `ae395c348e→3ac2307523`. **Nenhum código alterado** |
| Forma da supressão | 2 fingerprints **exatos** `commit:arquivo:regra:linha` (commit histórico `3516394b12`) + as 2 formas equivalentes `arquivo:regra:linha` para varredura de diretório. Nenhuma regra desligada, nenhum path em allowlist, `.gitleaks.toml` intocado |
| São só esses 2? | Gitleaks 8.30.1 no modo do PR (`origin/main..<pai>`, com `.gitleaks.toml` e `.gitleaksignore` do pai) em `ae395c348e` e `a3c425a5a5`: **exatamente 2 achados**, cujos fingerprints são idênticos aos suprimidos; nada mais |
| São falsos positivos? (valores **não** expostos; inspeção mascarada) | (1) `.agents/reviews/restaura-integrations-gitleaks-pr153-97be4018-24.md:15`: texto de parecer citando um **prefixo truncado de header JWT** (20 caracteres a partir de `eyJh`, seguidos de reticências literais), sem payload nem assinatura. (2) `.agents/skills/task-observer/scripts/validate-skill-bundle.py:2017`: fixture do cenário de autoteste `"secret"`/`title: "leak"`, valor alfanumérico de 32 caracteres com **24 de 31 pares em sequência (+1)**, padrão de sequência sintética. **Ambos FP confirmados** |
| Depois da supressão | Gitleaks no modo do PR (`origin/main..<ref>`, config e ignore da própria ref) nas 5 refs (`3ac2307523`, `3d703355a9`, `4adf56f030`, `662855f9d7`, `3ef5d1313f`): **no leaks found** |

Conclusão: **a supressão é legítima, mínima e não esconde segredo real.**

## 3. #561 — `onda-045/pend178-waivers` @ `f10c456848` (pai `7fca35c9da`, base `ae395c348e`)
| Verificação | Resultado |
|---|---|
| Escopo (`ae395c348e..f10c456848`) | `.trivyignore.yaml` (−194/+…: termina em `vulnerabilities: []`), `docs/security/AUDIT_WAIVERS.md`, `.github/workflows/ci.yml` e `dependency-review.yml` (`allow-ghsas` com 9 GHSAs → `''`), `tests/unit/security/trivy-pr-gate.test.ts` e o relatório em `.agents/runs/` |
| Direção | **Endurece**: remove todos os waivers; `fail-on-severity: high` mantido nos dois workflows; o teste passa a exigir zero waivers e `expired_at` válido em qualquer waiver futuro. Nenhum scanner desligado |
| Teste | worktree do auditor em detached `f10c456848`, health **APROVADO**; `trivy-pr-gate.test.ts` **2/2** |
| Segredos/PII | Gitleaks padrão sem allowlist `ae395c348e..f10c456848`: **no leaks found**; PII: nada |
| Não verificado | a alegação de que os 9 GHSAs estão de fato resolvidos nos lockfiles. Se algum persistir, a CI reprova (fail-closed, efeito desejado), sem risco de aceitar vulnerabilidade |
| Propriedade | `.github/workflows/**` é do 94-Tess; a mudança fica no escopo de waivers da ONDA-045 (99-Vito). Ciência registrada |

## 4. Veredito por PR
| PR | Head @ SHA | SHA aprovado de origem | Veredito | Observação |
|---|---|---|---|---|
| #557 | `onda-036/saneado-leadusecases` @ `3d703355a9` | `90eec7a5a7` (APROVADO) | **APROVADO COM RESSALVAS** | delta = supressão legítima. Ressalvas: T1 e R-BASE |
| #558 | `chore/onda-020-security-suite-failopen` @ `b7d5984d69` | o mesmo SHA (APROVADO) | **SHA APROVADO · PR BLOQUEADO** | `mergeable=CONFLICTING`. A head está na linha da `main` (`origin/main` + 3); contra a candidata, o PR traz a divergência inteira main↔candidata. Deve mirar a `main` |
| #559 | `onda-036/saneado-onda-021` @ `4adf56f030` | `99b28068eb` (APROVADO) | **SHA APROVADO COM RESSALVAS · PR BLOQUEADO** | `mergeable=CONFLICTING`. A resolução do conflito gera um SHA novo, que precisa de parecer |
| #560 | `onda-036/saneado-onda-023` @ `662855f9d7` | `465f2af6d6` (APROVADO) | **APROVADO COM RESSALVAS** | T1, R-BASE |
| #561 | `onda-045/pend178-waivers` @ `f10c456848` | — (primeiro parecer desta sessão) | **APROVADO COM RESSALVAS** | endurece a política; T1 e R-BASE (base `ae395c348e`) |
| #562 | `onda-036/saneado-pend171-drift-monitor` @ `3ef5d1313f` | `a3c425a5a5` (APROVADO COM RESSALVAS) | **APROVADO COM RESSALVAS** | as mesmas ressalvas de `a3c425a5a5` (T1, B1, A6) + R-BASE |
| base | `onda-036/saneado-candidata-20261129` @ `3ac2307523` | `ae395c348e` | **Supressão APROVADA · como alvo de integração: BLOQUEADO** | ver R-BASE |

## 5. Ressalvas
- **R-BASE (bloqueante para publicação, DECISÃO humana/00):** os PRs miram uma base que **não é a `main`** e que tem gates vermelhos herdados: format (9), `tsc` (1) e **frontend.test sem o fix M-P0-07**. Integrar nela não leva nada à `main` e, se essa branch for implantada, reintroduz o bypass de `/tools`.
  - Para publicar, os PRs devem mirar a `main`, um a um ou via um PR da candidata para a `main`.
  - O resultado do merge precisa de `format:check`, `tsc` e `test:unit` (incluindo `frontend.test`) verdes antes de qualquer deploy.
- **T1 (segurança):** todas as heads sobre `2f7feeaa2c`/`ae395c348e` estão sem o fix M-P0-07. Ver `09-parecer-PEND-171-a3c425a-20261201.md` §T1.
- **B1:** semântica do `PrismaCalendarSchedulerPort` (`null` × `fallback-event`) a decidir na integração com a `main`/ONDA-022.
- **Conflitos (#558, #559):** cada resolução gera um SHA novo, que exige parecer antes do merge.

Este parecer não autoriza merge, push nem deploy.
