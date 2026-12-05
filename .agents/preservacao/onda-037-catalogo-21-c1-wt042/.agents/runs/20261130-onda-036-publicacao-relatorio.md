# ONDA-036 — Publicação — Relatório parcial (2026-12-01, PARE no gate gitleaks)

Executor: Agente 00 (papel 94-Tess). Lock: `.agents/MISSAO_ATIVA-ONDA-036.md` (SUSPENSA_AGUARDANDO_DECISAO_HUMANA).

## PASSO 0B executado

| Ref | SHA | rev-parse | Parecer 09 (SHA exato, critério árvore) | Gitleaks (mb origin/main..ref) |
|---|---|---|---|---|
| feat/squad-100-criacao-20261125 (base) | 2f7feeaa2cbe | OK | n/a (base autorizada) | **2 achados** |
| integracao/candidata-consolidada-20261129 | ae395c348eec | OK | n/a | **2 achados** |
| fix/format-leadusecases-20261130 | 90eec7a5a778 | OK | APROVADO (`09-parecer-REAUDITORIA-CRM-90eec7a`) | **2 achados** |
| chore/onda-020-security-suite-failopen | b7d5984d69b2 | OK | APROVADO (`20261201-agente09-reauditoria-leva2-a` ref 1) | limpo (3 commits) |
| onda-021/p2-integracoes-transplante | 99b28068ebd8 | OK | APROVADO (`09-parecer-REAUDITORIA-ONDA-021-99b2806`) | **2 achados** |
| onda-023/p2-cobertura-formato | 465f2af6d616 | OK | APROVADO (`09-parecer-REAUDITORIA-ONDA-023-465f2af`) | **2 achados** |
| handoff/59-drift-monitor-bitrix-v2 | 4726419b8927 | OK | APROVADO (`20261201-agente09-reauditoria-leva2-b` ref 4) | **2 achados** |
| onda-003/ci-format-cont-20261129 | 32a3b99ff70c | OK | **SEM parecer no critério de árvore** → retido | não rodado |

## Achado gitleaks (PARE conforme regra)

2 ocorrências `generic-api-key`, ambas no commit `3516394b12`, dentro do range
`95db5dbd59..ae395c348e` (história compartilhada da candidata — por isso aparecem em
todas as refs derivadas; a ONDA-020, baseada em origin/main, saiu limpa):

1. `.agents/reviews/restaura-integrations-gitleaks-pr153-97be4018-24.md:15` — doc de revisão
   que cita um diff com placeholder de token (contexto de relatório, não credencial viva).
2. `.agents/skills/task-observer/scripts/validate-skill-bundle.py:2017` — fixture de teste do
   validador de skills (`api_key:` dentro de string de teste).

Avaliação do executor: **falso-positivo provável** — nenhum segredo real; commit NÃO está em
`origin/main` (seria publicado pela primeira vez). Valores não impressos (regra do prompt).
Decisão pendente do humano: (a) autorizar push assumindo FP documentado, ou (b) sanear os 2
arquivos — o que exige novos commits/SHAs e novos pareceres do Agente 09.

## Estado

- Nenhum push realizado. Nenhum PR criado.
- SHAs corrigidos pós-reconciliação format:check já reflevidos: 020 `b7d5984d69` (era
  `523799c55d`), PEND-171 `4726419b89` (era `054003993a`).
- Adendo ONDA-045: o REPROVADO do leva2-b sobre `35382321d9` (format:check) é **falso-positivo
  de CRLF** — medição equivalente à CI (`biome format` sobre o blob LF) sai idêntica;
  worktree CRLF faz `lineEnding:"auto"` mascarar. Branch T1 segue publicável quanto a formato.

## Atualização 2026-12-01 — Saneamento Controlado Gitleaks e Retificação Técnica do Adendo CRLF (AGENTS.md §35)

- **Saneamento Gitleaks concluído:** relatório completo em `.agents/runs/20261201-onda-036-saneamento-gitleaks-relatorio.md` e auditoria despachada em `.agents/handoffs/00-para-09-auditoria-onda036-saneamento-gitleaks-20261201.md`. Todas as 6 branches saneadas (`onda-036/saneado-*`) + ONDA-020 (`b7d5984d69`) passaram no gate Gitleaks (`EXIT 0`), com controle negativo aprovado e preservação integral das branches originais e retenção de `onda-003/ci-format-cont-20261129` (`32a3b99ff7`).
- **Retificação técnica do Adendo ONDA-045 acima:** medição empírica direta sobre o blob Git LF (`CR=0, LF=93`) com `biome 2.5.14 format --line-ending=lf` comprovou que `35382321d9` **falha legitimamente (`EXIT 1`)** na linha 77 (`len=103 > lineWidth 100`) — não era falso-positivo de CRLF. O commit sucessor **`5e1c374a4e`** (Agente 08 Dora) passa com **`EXIT 0`** sob medição LF equivalente à CI (`CR=0, LF=95`, `--line-ending=lf`) e já recebeu `APROVADO_COM_RESSALVAS` na leva 3; pedido formal de reavaliação/reconciliação encaminhado em `.agents/handoffs/00-para-09-reavaliacao-crlf-blob-lf-onda045-20261201.md`.
- **NO-GO global permanece vigente** — nenhum push, PR ou merge executado.
