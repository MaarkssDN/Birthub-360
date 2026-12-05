# HANDOFF — Agente 00 → AGENTE 09 (Silas) · Pareceres pendentes da Fase P2

- Data: 2026-11-30 · Origem: missão AGENTE-00-P2, tarefa T03
- Regime pedido: AUDITORIA independente (somente leitura sobre o objeto auditado; escrita apenas em `.agents/runs/` e `.agents/reviews/`)
- Regra: o executor nunca audita o próprio código; parecer vinculado ao SHA final exato.

## Pareceres solicitados (SHA a SHA)

| # | Onda | SHA final | Branch/ref | Contexto |
|---|---|---|---|---|
| 1 | ONDA-018-P2 | `0856385a34156bab80225e6f2388672c929165e9` | `onda-018/p2-pr549` | PR #549 flake+formato. **Tree-idêntica a `32a3b99ff7` (ONDA-003)** — um parecer cobre as duas candidatas equivalentes; verificar `git rev-parse <sha>^{tree}` = `290409559b442cb2be9303a0d204818dcc61cad4`. Delta: 2 arquivos de teste, +16/−25, formatação biome. Relatório: `.agents/runs/20261130-onda-018-p2-relatorio.md` |
| 2 | ONDA-020-P2 | `213562c95b` | `chore/onda-020-security-suite` (= `origin`, tree limpa) | Suíte de segurança/CI: `test:security` 40/40, `security:gate` exit 0, fail-closed reauditado. **Atenção**: a candidata `ae395c348e` NÃO contém o mecanismo — parecer deve cobrir o conteúdo da suíte em si. Relatório: `.agents/runs/20261130-onda-020-p2-relatorio.md` |
| 3 | ONDA-022-P2 | `4cd9304c04` | `onda-022/p2-privacidade` | Privacidade/WhatsApp: 214/214 + 69/69 testes; inclui port de `businessWindow` (cross-ownership cadência — registrar ciência) e novo `PrismaCalendarSchedulerPort.test.ts`. Relatório: `.agents/runs/20261130-onda-022-p2-relatorio.md` |
| 4 | ONDA-023-P2 | `9d35263967` | `onda-023/p2-cobertura` | Cobertura/Stryker: correção de bug real em `apiKey.routes.test.ts`, cobertura medida, Stryker dealClosure 70.77→90.77%. Relatório: `.agents/runs/20261130-onda-023-p2-relatorio.md` |
| 5 | ONDA-021-P2 | **A DEFINIR** | `onda-021/p2-integracoes-transplante` (branch nova, a criar) | Aguardando transplantação (handoff `00-para-executor-021-transplantacao.md`). Emitir parecer quando o SHA final existir — não auditar a working tree frágil. |

## Já cobertos (não repetir)

- ONDA-024: parecer APROVADO COM RESSALVAS já emitido sobre `ae395c348e` (`.agents/runs/20261130-onda-024-p2-relatorio.md`).
- ONDA-019/AOC: fora do escopo desta rodada (projeto separado, retirado do escopo em 30/11 — ver `48-RETIRADA-ESCOPO-AOC-20261130.md`).

## Condições para liberação de publicação (ONDA-036)

Cada ref candidata só publica após: parecer 09 no SHA final + Gitleaks limpo + análise de PII + deliberação humana individual por ref. Nenhuma publicação direta, nenhum merge na main.

## Saída esperada

Parecer por SHA no formato do contrato (APROVADO | APROVADO COM RESSALVAS | REPROVADO | BLOQUEADO | NÃO VERIFICADO | NÃO APLICÁVEL), gravado em `.agents/reviews/` e referenciado em `.agents/runs/`.
