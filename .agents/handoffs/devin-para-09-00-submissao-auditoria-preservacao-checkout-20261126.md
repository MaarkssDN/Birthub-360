# HANDOFF — Submissão à auditoria independente: preservação do checkout principal

- **De:** Devin (executor da preservação — **não emite parecer sobre o próprio trabalho**)
- **Para:** Agente 09 (Silas) / Agente 00 (Astra) — auditoria independente
- **Data:** 2026-11-26
- **Objeto:** snapshot `d3ccc717fc5c8f4081b4763de060cb1309697e15`
  em `refs/heads/preservacao/checkout-principal-20261126`

## Materiais para o auditor

| Item | Local |
|---|---|
| Commit/árvore preservada | `preservacao/checkout-principal-20261126` (repo local) |
| Bundle incremental verificado | `D:\PRESERVACAO\checkout-principal-20261126\preservacao-checkout-principal-20261126-incremental.bundle` (requer HEAD `8b4d9272`) |
| Cópia física integral (790 arq) | `D:\PRESERVACAO\checkout-principal-20261126\files\` |
| Manifesto sha256 | `MANIFESTO_PRESERVACAO.json` (mesma pasta + pasta de auditoria) |
| Verificação de equivalência | `VERIFICACAO_EQUIVALENCIA.json` (740/740, 0 falhas) |
| Inventário classificado | `D:\AUDITORIA_GLOBAL_WORKTREES\DEVIN\CHECKOUT_PRINCIPAL\` (10 artefatos) |
| Plano de commits temáticos | `PLANO_COMMITS_LOGICOS.md` — **revisão só após reconciliação global** |

## Escopo do pedido de parecer

1. Integridade do método (índice temporário, commit-tree, sem toque no checkout).
2. Completude da preservação vs. os 790 arquivos inventariados.
3. Correção da segregação (50 arquivos físico-somente: 4 PDFs/PII,
   21 `_aoc_import`, 25 leases).
4. Adequação do bundle e do procedimento de recuperação.
5. Reconciliação dos achados com a auditoria global de worktrees.

## Declaração de independência

O executor (Devin) não emite parecer de aprovação sobre este trabalho.
O checklist de verificação independente deve ser executado por agente
distinto, preferencialmente reexecutando `VERIFICACAO_EQUIVALENCIA`
e amostrando blobs do bundle em clone isolado.
