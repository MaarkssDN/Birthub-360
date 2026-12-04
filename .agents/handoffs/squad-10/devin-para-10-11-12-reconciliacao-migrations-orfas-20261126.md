# HANDOFF — Reconciliação de migrations órfãs × schema.prisma

- **De:** Devin (auditoria checkout principal, 2026-11-26)
- **Para:** Squad 10 — Mara (10), Pietro (11), Vera (12)
- **Prioridade:** P1 — bloqueia qualquer integração das migrations
- **Status:** RECONCILIAÇÃO SOLICITADA — integração NÃO autorizada

## Contexto

A auditoria do checkout principal (`feat/squad-100-criacao-20261125`,
HEAD `8b4d92729eee4c063b37953681cf55c4d8fffa7c`) encontrou duas migrations
não rastreadas **sem a contrapartida correspondente em `prisma/schema.prisma`**:

| Migration | Cria/altera | Ausência no schema |
|---|---|---|
| `prisma/migrations/20261120120000_swarm_audit_log/migration.sql` | tabela `SwarmAuditLog` (+ FK, índice) | model `SwarmAuditLog` inexistente |
| `prisma/migrations/20261124120000_add_deletedby_deletereason_4_models/migration.sql` | colunas `deletedBy`/`deleteReason` em `Agent`, `AgentSession`, `CadenceSequence`, `Workflow` | campos ausentes nos 4 models |

Ambas estão preservadas na branch `preservacao/checkout-principal-20261126`
(commit `d3ccc717fc5c8f4081b4763de060cb1309697e15`) como **material de
recuperação**, não como candidatas a merge.

## Hipótese de trabalho

O schema correspondente provavelmente vive em worktree do Squad 10 ainda
não mergeada (existem 149 worktrees no repositório). Pedido:

1. Localizar a worktree/branch que contém o `schema.prisma` com
   `SwarmAuditLog` e `deletedBy/deleteReason` nos 4 models.
2. Confirmar se as migrations são as versões canônicas ou se há versões
   divergentes em outras branches (confrontar com `CROSS_REFERENCE_790.csv`
   da auditoria em `D:\AUDITORIA_GLOBAL_WORKTREES\DEVIN\CHECKOUT_PRINCIPAL\`).
3. Resolver a colisão de timestamp: dois diretórios de migration com
   prefixo `20261120120000` (`swarm_audit_log` ×
   `onda2_soft_delete_activity_timeline`).
4. Reportar a decisora (manter/regerar/descartar) de cada migration.

## Restrições

- **Não aplicar** as migrations em nenhum ambiente sem decisão do Squad 10.
- **Não commitar** `prisma/migrations/**` isoladamente — schema e migration
  devem viajar juntos (expand/contract, runbook `docs/security/runbooks/MIGRATION_ROLLBACK.md`).
- Evidências: `D:\PRESERVACAO\checkout-principal-20261126\` e
  `D:\AUDITORIA_GLOBAL_WORKTREES\DEVIN\CHECKOUT_PRINCIPAL\` (MATRIZ_DUPLICIDADES.csv
  itens DUP-03/04/05, PARECER_TECNICO_FINAL.md §2 C-2).
