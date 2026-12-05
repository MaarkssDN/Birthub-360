# CHECKPOINT 2 — ONDA-035 preservação final (2026-11-30 ~21:10)

Varredura v3 paralela (xargs -P4, exclusão de node_modules/dist/build) em /tmp/scan-out4 — ~98/152 worktrees concluídas, ~54 pendentes.

## Commits de preservação (9 branches novas)
| Branch | SHA | Origem | Arquivos |
|---|---|---|---|
| agente/50-dailyplan-idor-s50-preservacao | 951edcf7c379de5cec5fe7df8245c2b23f11cf1f | wt-50-dailyplan (health REPROVADO: index.lock) | 3 |
| preservacao/main-checkout-20261130 | ad374e0cd17d7cd5199bbfac023560a96f178d9d | checkout principal @4a0c45071a | 202 |
| onda-037/catalogo-21-c1-preservacao | 268e6c0296982c6b221f5589687cd9812ae96947 | wt-37-c1 @2f7feeaa2c | 2 |
| agente/42-stage-transitions-s40-preservacao | 8c482158328623ebb775ae984b32fb15fceb1c51 | wt-42-stages @d2b7bcfcac | 1 |
| analyze_merged_worktrees-preservacao | 8f82243e47e52162a4b28d98076d2ca2a53fd45e | Antigravity analyze_merged_worktrees @5422d99c3e | 16 |
| parallel_task_force_worktrees-preservacao | 077a9440ac13ab6d143ee57d29ad3cf3555dd05b | Antigravity parallel_task_force_worktrees @0d790443d1 | 5 |
| global_birthub_audit_diagnosis-preservacao | d186a92281e80e874e183253b21ca66d293724d8 | Antigravity @ae395c348e | 1 |
| reconstruct_ux_ui_system-preservacao | c4e192b28128d15810f467b102394e532781aedb | Antigravity @64c0a17477 | 1 |
| integracao/onda-8-preservacao | 001213138d8323d7b024d386a9fab7c346a16610 | resgate-worktrees @564844ee44 | 2 |

Método: commits via plumbing (hash-object -w + commit-tree) para worktrees sem checkout — disco D: a 98%.

## Classe D acumulada (para humano)
- docker-compose.yml variantes em: handoff-72-75-meetings, handoff-78-finops, wt-37-c1, wt-42-stages, squad-00/wt-02-harness, squad-00/wt-integracao, squad-40/wt-integracao (portas expostas 6379/7700/9000 — reverte hardening)
- seed_users.ts + .bat + playwright.config + .prettierignore (cópias locais stale; seed_users contém e-mails reais)
- handoff-72-75/78-finops: 12.833 deleções staged anômalas + arquivos recriados untracked
- audit-09-213562c: .audit-probe/ (worktree excluída de commits por regra)

## Observação ONDA-022 (passo 1)
Sem commit necessário — SHA permanece e7f5dd9a5a72c4bee05c27ae3c83357c34f4ae5b; Agente 09 pode reauditar esse SHA.
