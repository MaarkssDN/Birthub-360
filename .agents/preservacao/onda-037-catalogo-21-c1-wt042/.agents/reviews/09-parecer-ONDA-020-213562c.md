# PARECER 09-SILAS — ONDA-020 · Suítes de Segurança e CI

- **Auditor:** Agente 09 (Silas) — auditor independente oficial. Não sou autor de nenhum arquivo auditado.
- **Data:** 2026-11-29
- **Objeto auditado:** commit `213562c95b454a6ec550b4c6c2715990cfb87735`
  - Branch: `chore/onda-020-security-suite` (local + `origin`, push executado pela ONDA-036)
  - Worktree: `D:\Github\Birthub-360-worktrees\wt-onda-020-seguranca` (locked, HEAD = SHA auditado)
  - Base: `origin/main` @ `9dbb4445c96c4f2a338180ac75942f8e2f0c5e58` — merge-base confirmado; branch 1 commit à frente, sem divergência
- **Escopo do diff:** 7 arquivos, +366/−2 — `.github/workflows/ci.yml`, `.gitleaks.toml`, `.gitleaksignore`, `package.json`, `scripts/ci/security-gate.mjs`, `tests/security/security-inventory.json`, `vitest.security.config.ts`. `git diff --name-only origin/main...SHA` confere exatamente esses 7 paths — escopo cirúrgico, nenhum arquivo de produção `src/` tocado.
- **Fontes:** `32-ONDAS-DE-EXECUCAO/ONDA-020/` (RELATORIO-CONSOLIDADO, T01–T08, evidências JSON), prompt `ONDAS/ONDA-020.txt`, checklist WAVES do pacote V4.

## Veredito da onda: APROVADO COM RESSALVAS

A entrega é real, reproduzível e fail-closed. As ressalvas são de evidência de CI pendente (estrutural — depende de PR/merge) e de risco operacional já declarado pelo executor; nenhuma é fraude, simulação ou gate pulado.

## Verificação independente executada pelo auditor (não herdada do executor)

| Verificação | Método | Resultado |
|---|---|---|
| SHA existe e é o auditado | `git cat-file -t`, `git log -1`, `git branch --contains` | commit íntegro; branch local e remota apontam para ele |
| Isolamento | worktree exclusiva `wt-onda-020-seguranca`, branch nova, base `origin/main` | conforme GATE 1 |
| Contagem de casos × inventário | `grep -cE '^\s*(it\|test)\('` nos 3 arquivos no SHA | 13 + 7 + 20 = **40**, idêntico a `security-inventory.json` (`totalCases: 40`, `allowedSkips: []`) |
| Execução real da suíte | `npx vitest run -c vitest.security.config.ts` na worktree do SHA | **3 arquivos, 40/40 passed**, 0 failed/skip |
| Gate fail-closed (cenário verde) | `npm run security:gate` na worktree | `APROVADO — 40/40 casos, 0 falhas, 0 skips` exit 0; relatório JSON gravado em `reports/security-gate/` (ignorado pelo git — worktree permanece limpa) |
| Lógica fail-closed do gate | leitura integral de `scripts/ci/security-gate.mjs` | exit 1 em: inventário/config/dir ausente, arquivo extra/ausente vs inventário, contagem ≠ 40, qualquer falha, skip fora de `allowedSkips`, relatório JSON inválido |
| Wiring no CI | diff de `.github/workflows/ci.yml` | job `security-gate` próprio (sem Postgres/Redis, actions pinadas por SHA); agregador `build` inclui `needs: [..., security-gate, ...]` + `test "$SECURITY_GATE_RESULT" = success` + linha no step summary |
| Secret scan não desativado | `ci.yml` no SHA | `workflow_dispatch:` presente (linha 11); job `secret-scan` ativo com `gitleaks-action` + `GITLEAKS_CONFIG: .gitleaks.toml`; `useDefault = true` mantido |
| Supressões gitleaks | diff `.gitleaks.toml`/`.gitleaksignore` | apenas paths de fixtures/testes/governança + 5 fingerprints commit+linha exatos; **nenhum path de produção, nenhuma regra removida**; `.env.codespace` marcado como ACHADO REAL histórico com remediação = rotação (não declarado falso) |
| Segredos no commit | inspeção do diff completo | somente hashes SHA-256 e fingerprints — nenhum valor de credencial introduzido |
| `npm test` | diff `package.json` | passa a incluir `test:security` antes de integration/e2e — suíte dormente agora oficial |

## Tabela item × veredito × evidência

| Item | Veredito | Evidência |
|---|---|---|
| ONDA-020-T01 — Inventário tests/security | **g** | `security-inventory.json` canônico; contagem real 40 conferida no SHA; 3 arquivos classificados (unit-integration/unit) |
| ONDA-020-T02 — Config oficial + isolamento | **g** | `vitest.security.config.ts` (node, setup mocks, fileParallelism:false); suíte executa e passa na worktree do SHA |
| ONDA-020-T03 — ~40 casos com evidência individual | **g** | reproduzido 40/40; `EVIDENCIA-T03-vitest-report.json` + relatório por caso em `reports/security-gate/vitest-report.json`; falhas classificadas no T06 |
| ONDA-020-T04 — 102 achados gitleaks classificados | **g** | anexo `RELATORIO-T04-ANEXO-TABELA.md`: 102/102 (72 fixture, 18 FP, 9 documental, 3 segredo real histórico); nenhum valor exposto |
| ONDA-020-T05 — Restaurar workflow_dispatch legitimamente | **y** | trigger e scan ativos e allowlist mínima verificada no diff; **ressalva:** evidência de run real do `workflow_dispatch` segue pendente — push de branch não dispara workflow; exige PR/dispatch após merge |
| ONDA-020-T06 — Triagem vulns + auditoria config (09-Silas) | **y** | o parecer interno foi declarado AUTO-AVALIAÇÃO (auditor = sessão executora) — gate "auditor ≠ autor" não satisfeito na época; **sanado por este parecer independente**; triagem de vulns real e completa |
| ONDA-020-T07 — Security Gate explícito no CI | **y** | gate implementado, fail-closed por código, reproduzido verde localmente; cenários de falha controlada (skip/contagem) reportados com exit 1 — **ressalva:** evidência de run real no CI pendente de PR (mesmo bloqueio da T05) |
| ONDA-020-T08 — Relatório consolidado | **g** | `RELATORIO-CONSOLIDADO-ONDA-020.md` completo, honesto sobre pendências (evidência CI, rotação de segredos), sem omitir falhas |

## Falhas / rejeições

Nenhuma. Nenhum indício de evidência simulada, gate pulado, scanner desativado ou mock disfarçado. O executor declarou explicitamente os bloqueios de evidência de CI em vez de simular runs.

## Riscos e pendências registradas

1. **R1 (médio):** `security-gate` e o `secret-scan` em `workflow_dispatch` ainda não têm run real — branch pushed mas sem PR. Critério de "evidência de run" fica pendente até abertura de PR/merge. Não é defeito da mudança; é dependência de publicação.
2. **R2 (baixo):** caso de performance da suíte com threshold <500ms pode flakkar em runner CI sob contenção (registrado pelo executor; mitigação possível: folga ou rerun).
3. **R3 (alto, fora do diff):** 3 credenciais dev/Codespace em `.env.codespace @f0b25e3c3b` permanecem no histórico — rotação é remediação correta; handoff ao Squad 90 já emitido. PEND-179 (10 secret alerts + repo público) segue aberto — decisão humana.
4. **R4:** o scan de `workflow_dispatch` cobre todas as refs — branches futuros com fixtures credential-shaped podem reintroduzir achados; a allowlist path-based é o contrato documentado.

## Conformidade com travas

- Escopo da onda respeitado; nenhuma invasão de ONDA-018 (branch do PR #549 intocado — fix foi commitado separadamente pela ONDA-036 em `a8e5d998c5`).
- Worktree exclusiva, branch nova, sem push direto do executor (push autorizado e executado pela ONDA-036 com gitleaks limpo).
- Sem merge, sem force-push, sem reescrita de histórico, sem desativação de scanner, sem redução de cobertura.
- AOC não homologado; NO-GO global mantido.

## Próximos passos recomendados

1. Agente 00: abrir PR de `chore/onda-020-security-suite` para gerar runs reais de `security-gate` e `secret-scan` (workflow_dispatch + PR checks) — fecha R1.
2. Squad 90/Safira: executar rotação das 3 credenciais `.env.codespace` se houver indício de reúso (R3).
3. Inventário (Agente 00): PEND-112 → candidato a CONCLUÍDO após run de CI; PEND-113 → EM_EXECUÇÃO até evidência de dispatch; PEND-030 parcial conforme T03.

**Parecer:** **APROVADO COM RESSALVAS** — válido exclusivamente para o SHA `213562c95b454a6ec550b4c6c2715990cfb87735`. Se o SHA mudar, esta auditoria perde validade.
