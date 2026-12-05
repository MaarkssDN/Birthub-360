# HANDOFF 00 → 09 (SILAS) — AUDITORIA DO SHA CANÔNICO AOC (30/11/2026)

De: Agente 00 (Astra) · Para: Agente 09 (Silas) · Data: 2026-11-30
Natureza: solicitação de auditoria independente (somente leitura) — decisão humana D-LOTE-01 já tomada.

## Pedido

Auditar o SHA canônico AOC **`c2c5811`** (worktree `wt-onda-019-t02`, repo `D:\Github\BIRTHUB-360-AI-OPERATIONS-CENTER`, branch candidata `p0-consolidada`) ANTES de qualquer publicação.

## Contexto da decisão humana (D-LOTE-01)
- Linha canônica AOC = **LOCAL c2c5811**. Parecer comparativo anterior concluiu que `origin/main` (`18b2065`) **NÃO cobre o P0**: jti, evidência server-stamped, veredito ao auditor designado, POST /api/audits, parada de emergência persistida.
- **Proibido** merge `--allow-unrelated-histories` (apenas 1/16 arquivos comuns idênticos).
- Publicação futura: SOMENTE branch NOVA no remoto, nunca force-push/overwrite de origin/main, e só após seu parecer neste SHA + autorização por ref do humano.
- Harvest do remoto fica para onda posterior: matriz rota×papel/deny-by-default, sessão opaca com tenant e actorKind verificado, SqliteKillSwitch (bootstrap + persistência real).

## O que auditar
1. Integridade do SHA `c2c5811` vs. trabalho entregue pelas ondas AOC (045 testes/tsc limpos segundo relatório ONDA-019).
2. Cobertura dos 5 itens de P0 listados acima.
3. Residuais conhecidos: revogação multi-instância, tokens sem jti, e-mail pessoal em `migrations/0002` (PEND-127 — pseudonimizar sem reescrever histórico, depois da auditoria).
4. Emitir parecer em `.agents/reviews/` do repo AOC (ou onde o protocolo do repo indicar).

## Lembrete do handoff anterior
Já solicitado neste mesmo pacote: auditoria de `4a0c45071a` (ONDA-037) e dos commits swarm `bb519d0d9a`/`ee025842f6` (`00-para-09-auditoria-saneamento-v5.md`).

## Retirada de escopo — 30/11/2026 (Agente 00, autor deste handoff)
Status: FORA DO ESCOPO — projeto separado. Por decisão do orquestrador humano, o AOC não faz mais parte do Birthub 360 (projeto separado, será renomeado); D-LOTE-01 foi retirado do lote. Este pedido de auditoria NÃO deve ser executado como trabalho do Birthub 360; o pedido original acima fica como registro e segue para o projeto novo via `D:\PRESERVACAO\BIRTHUB360_OPERACAO_GLOBAL_CONSOLIDACAO_E_EXECUCAO\ITENS-DO-PROJETO-SEPARADO-AOC.csv`. Fato informado pelo humano (não verificado aqui): o clone AOC foi re-clonado em 30/11 12:13 e não contém mais `c2c5811` nem as branches `wave/p0-*`.
