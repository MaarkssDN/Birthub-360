# PARECER 09-SILAS — ONDA-003 (PR #549 — Estabilização de CI)

- **Data:** 2026-11-28 · **Auditor:** Agente 09 (Silas)
- **Objeto:** `RELATORIO-CONSOLIDADO-ONDA-003.md` — 8/8 CONCLUÍDAS
- **Pareceres anteriores:** `ONDA-003-PR549-PARECER-SILAS-20261128.md` e
  `09-onda003-pr549-pos-correcao-19b7794f.md` → APROVADO_COM_RESSALVAS
- **HEAD à época:** PR #549 @ `19b7794f`

## Veredito

**APROVADO_COM_RESSALVAS** — reconfirmo o parecer anterior: o PR está correto no
diff, mas **não é merge-ready**. Esta sessão verificou que a situação não melhorou —
piorou em um aspecto: o fix do flake está em worktree detached não pushada.

## Verificação independente (estado atual)

- PR #549 HEAD `19b7794f`: 22 checks SUCCESS, 2 FAIL — `application gate` (flake E2E
  `commercial-v3-api-smoke` evaluate-redteam, ~50% dos runs, timeout 60s) e `build`
  (rollup derivado). Schemathesis/SonarQube/CodeQL/Visual Regression verdes.
- **Fix do flake (ONDA-018) está em `wt-ONDA-018-pr549` detached, não commitado/pushado**
  — o trabalho de estabilização existe mas não protege o PR. Se a worktree for
  saneada sem resgate, o fix se perde (mesmo risco PEND-140).
- `format:check` vermelho com 4 arquivos — pendente.
- Alerta de duplicidade: `wt-ONDA-003-t03` (branch `onda003/t03-ci-fix`) com deleções
  staged massivas em `.agents/**` — possível segunda sessão wedged; não tocada,
  aguarda deliberação (correto).
- Worktree `onda003/t03-ci-fix` contém o commit `2683f7a0ba` dos splits Squad 60 —
  a branch carrega mais do que o nome sugere.

## Ressalvas

- R1 (bloqueante para merge): flake E2E não resolvido em branch pushada + flake é
  pré-existente (não regressão do diff) — deliberação humana entre exceção
  documentada, re-run, ou nova onda de mitigação. Minha recomendação técnica:
  resgatar o fix da wt-ONDA-018 para branch própria antes de decidir.
- R2: revisão humana de baselines visuais pendente.
- R3: warning Schemathesis (169 ops só 401/403) e ~100 alerts CodeQL baseline —
  dívida registrada, não bloqueante.

## Recomendação

Manter PR #549 **fora de merge** até: fix do flake commitado/pushado em branch
revisável, format:check verde, e deliberação humana sobre baselines. O PR é bom;
o processo é que não fechou.
