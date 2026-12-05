# CHECKPOINT 1 — ONDA-035 preservação final (2026-11-30 ~20:20)

Varredura hash-vs-blobset em andamento (2 scans paralelos: /tmp/scan-out2 prioridade, /tmp/scan-out3 restante).

## Commits de preservação já criados
| Branch | SHA | Origem | Arquivos |
|---|---|---|---|
| agente/50-dailyplan-idor-s50-preservacao | 951edcf7c379de5cec5fe7df8245c2b23f11cf1f | squads/squad-50/wt-50-dailyplan (health gate REPROVADO: index.lock) | 3 (dailyPlan.service.ts, dailyPlanNotes.service.ts, teste) |
| preservacao/main-checkout-20261130 | ad374e0cd17d7cd5199bbfac023560a96f178d9d | checkout principal @4a0c45071a (ONDA-037 congelada) | 202 (.agents docs + CHECKLIST-ONDAS + PROMPTS-SESSES-ONDAS + fix tenant scope script) |
| onda-037/catalogo-21-c1-preservacao | 268e6c0296982c6b221f5589687cd9812ae96947 | onda-037-catalogo21/wt-37-c1 @2f7feeaa2c | 2 (MAPA-MODULOS.md, product-modules.ts rascunho) |
| agente/42-stage-transitions-s40-preservacao | 8c482158328623ebb775ae984b32fb15fceb1c51 | squads/squad-40/wt-42-stages @d2b7bcfcac | 1 (tsconfig.audit-silas.json) |

## Classificações preliminares
- A (já preservado): wt-04-env, wt-44-contracts, wt-60-voice, wt-96-sessions (missing=0)
- C (lixo): wt-42-stages → 1786 arquivos node_modules.partial-audit
- D (humano): handoff-72-75-meetings e handoff-78-finops → 8-9 arquivos raiz (docker-compose c/ portas expostas, .bat locais, seed_users.ts c/ e-mails reais, playwright.config) + 12.833 deleções staged anômalas; wt-42-stages docker-compose.yml (reverte hardening); wt-37-c1 idem arquivos raiz
- Pendente: ~80 worktrees restantes em varredura
