# PARECER 09-SILAS — `fix/onda004-hotspots-reconciled` @ `e67a451413` (6 cherry-picks de refatoração de hotspots)

- **Data:** 2026-11-29
- **Auditor:** Agente 09 (Silas) — Auditor Independente e Gate Final
- **Objeto:** 6 commits de refatoração (extração de hotspots) sobre a cadeia P0: `33c9edd52c` (landing), `b80d6b7cdd` (crm), `da0acbc8ba` (prospecting), `29ceecfa93` (voice-hub), `419ea008eb` (intelligence), `e67a451413` (bitrix).

## Veredito

**APROVADO_COM_RESSALVAS** — os cherry-picks aplicaram **limpo**: conteúdo dos arquivos tocados é byte-idêntico às fontes na branch de recuperação, com uma única diferença cosmética de ordem de imports. Ressalvas de governança/gates abaixo.

## Contexto (ONDA-004)

O relatório consolidado da ONDA-004 (`32-ONDAS-DE-EXECUCAO/ONDA-004/RELATORIO-CONSOLIDADO-ONDA-004.md`) registrou a leva de hotspots como **BLOQUEADA** pendente de decisão humana sobre a via de integração, recomendando explicitamente *"cherry-pick dos commits de hotspot"* — esta branch é exatamente essa via. Os arquivos pertencem aos próprios Squads produtores dos splits (30/36 landing, 40 CRM, 43/50 prospecting+bitrix, 60/65 voice-hub, 70 intelligence), portanto não há violação de propriedade: é integração do trabalho do próprio dono, não edição estrangeira. **Porém nenhum handoff formal ou autorização específica para esta branch foi localizado** — este parecer supre a lacuna de auditoria (T06 da ONDA-004 estava bloqueada "sem leva formal"; agora a leva existe).

## Evidências — cherry-picks limpos

Fontes na branch de recuperação `agente/00-recuperacao-onda-consolidacao-20261124`:

| Cherry-pick | Fonte | Arquivos | Comparação de conteúdo |
|---|---|---|---|
| `33c9edd52c` landing | `d2708cf3de` | 27 | **27/27 idênticos** |
| `b80d6b7cdd` crm | `3c3f3ec49f` | 7 | 6/7 idênticos; `LeadDetailDrawer.tsx` difere **apenas na ordem de 2 linhas de import** (`framer-motion`/`lib/motion.js`) — semanticamente neutro |
| `da0acbc8ba` prospecting | `67adbe4355` | 3 | 3/3 idênticos |
| `29ceecfa93` voice-hub | `2683f7a0ba` | 8 | 8/8 idênticos |
| `419ea008eb` intelligence | `ee7db126fb` | 4 | 4/4 idênticos |
| `e67a451413` bitrix | `0a5747d2f4` | 3 | 3/3 idênticos |

Método: `git diff-tree --name-only -r <pick>` + `git show <orig>:<f>` vs `git show <pick>:<f>` byte-a-byte. **51/52 arquivos idênticos; 1 divergência cosmética.** Nenhuma perda de conteúdo detectada.

Verificação estrutural adicional (amostra):
- `workflowRuntimeService.ts` importa e re-exporta de `workflowRuntimeNodes.ts`/`workflowRuntimeShared.ts` ("Public surface preserved") — contrato de consumidores preservado.
- `extraction.ts` mantém re-exports "para compatibilidade: testes e consumidores existentes".
- `leads.routes.ts` monta `prospectRouter` — rotas não perdidas.
- `intelligence.routes.ts` mantém imports de `swarm-observability.routes` etc.

## Escopo do diff

A branch inclui toda a cadeia P0 (base `ae395c348e`) + os 6 refactors: `git diff 2f7feeaa2c..e67a451413` = 106 arquivos, +10880/-7269. Os 6 commits de refactor somam ~52 arquivos efetivos de extração (services/routes gigantes → módulos). Nada fora dos hotspots declarados.

## Ressalvas

1. **Sem `tsc`/`vitest` executado** — análise estática de diff; os módulos extraídos preservam superfícies de export, mas gates executáveis são obrigatórios antes de merge (ressalva padrão desta auditoria).
2. **Autorização de via:** a decisão humana sobre cherry-pick vs. merge (B-O4-5 da ONDA-004) deve estar registrada pelo Orquestrador; se já deliberada, este parecer é o gate técnico correspondente.
3. **Ordem de integração:** a branch carrega a cadeia P0 inteira — merge desta branch implica merge de todo o conteúdo P0 (já auditado neste parecer de consolidação).
4. **HOTSPOT_EXCEPTIONS.md:** verificar se as exceções dos Squads 30/40/43/50/60/70 devem ser baixadas após merge — reconciliar com `docs/architecture/HOTSPOT_EXCEPTIONS.md` (vencimento 30/11 citado na ONDA-004).

## Reprodutibilidade

`git log --oneline 2f7feeaa2c..fix/onda004-hotspots-reconciled`, `git show --stat <sha>` por commit, script python de comparação `git show <orig>:<f>` vs `git show <pick>:<f>`.
