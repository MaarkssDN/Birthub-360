# ONDA-035 — PRESERVAÇÃO FINAL · Relatório (2026-11-30 → 2026-12-01)

Executor: sessão Devin sequencial do plano enxuto (Agente 00 coordenando).
Método: varredura `git status` + `git ls-files --others --exclude-standard` por worktree; cada arquivo hasheado (`git hash-object`) e comparado ao blobset de todos os objetos referenciados por refs (`/tmp/all_blobs.txt`, 107.956 blobs). Classes: A=jÁ preservado (hash em commit), B=trabalho real→commit, C=lixo regenerável, D=dúvida/segredo/PII→humano.
Commits: branches novas `<branch>-preservacao` a partir do HEAD de cada worktree; para worktrees sem checkout/íntegras, commit via plumbing (`hash-object -w` + `commit-tree` + `update-ref`) — disco D: a 98%.

## 1. Branches de preservação criadas (19) — SHAs para o Agente 09

| # | Branch | SHA | Origem | Arquivos |
|---|---|---|---|---|
| 1 | `preservacao/main-checkout-20261130` | `ad374e0cd17d7cd5199bbfac023560a96f178d9d` | checkout principal @4a0c45071a (ONDA-037 congelada — nunca commitado no checkout) | 202 (.agents missões/handoffs/runs/pareceres, CHECKLIST-ONDAS.md/.html, PROMPTS-SESSES-ONDAS.md, fix tenant-scope em scripts/create-user-marcelin-all-roles.ts) |
| 2 | `agente/50-dailyplan-idor-s50-preservacao` | `951edcf7c379de5cec5fe7df8245c2b23f11cf1f` | squads/squad-50/wt-50-dailyplan @a08e841a0c — health gate REPROVADO (index.lock + node_modules parcial) → transplantado p/ worktree nova | 3 (dailyPlan.service.ts, dailyPlanNotes.service.ts, dailyPlan.service.test.ts) |
| 3 | `onda-037/catalogo-21-c1-preservacao` | `268e6c0296982c6b221f5589687cd9812ae96947` | onda-037-catalogo21/wt-37-c1 @2f7feeaa2c | 2 (MAPA-MODULOS.md, product-modules.ts rascunho 205 linhas) |
| 4 | `agente/42-stage-transitions-s40-preservacao` | `8c482158328623ebb775ae984b32fb15fceb1c51` | squads/squad-40/wt-42-stages @d2b7bcfcac | 1 (tsconfig.audit-silas.json) |
| 5 | `analyze_merged_worktrees-preservacao` | `8f82243e47e52162a4b28d98076d2ca2a53fd45e` | Antigravity analyze_merged_worktrees @5422d99c3e | 16 scripts forenses (1 arquivo-lixo `.agents` fora) |
| 6 | `parallel_task_force_worktrees-preservacao` | `077a9440ac13ab6d143ee57d29ad3cf3555dd05b` | Antigravity parallel_task_force_worktrees @0d790443d1 | 5 docs/runs DEM-20261123 (arquivo-lixo ` else echo MISSING:` excluído) |
| 7 | `global_birthub_audit_diagnosis-preservacao` | `d186a92281e80e874e183253b21ca66d293724d8` | Antigravity global_birthub_audit_diagnosis @ae395c348e | 1 (ADR-018 EC2 vs ECS/EKS) |
| 8 | `reconstruct_ux_ui_system-preservacao` | `c4e192b28128d15810f467b102394e532781aedb` | Antigravity reconstruct_ux_ui_system @64c0a17477 | 1 (LOTE-03 planejamento reconciliação) |
| 9 | `integracao/onda-8-preservacao` | `001213138d8323d7b024d386a9fab7c346a16610` | Birthub-360-resgate-worktrees @564844ee44 | 2 (feature-flags.ts + parecer Silas onda-7) |
| 10 | `preservacao/bh-audit-a08` | `a99356a02253c9c82ec7dd5fff8e5d97306d45c8` | Temp/bh-audit-a08 @a08e841a0c (detached) | 9 (handoff doc v535a, LOCAL_FIRST, ci-cd-gate, observability RUNBOOK+prometheus, sample.pdf, 2 testes integração, migration backfill) |
| 11 | `handoff/96-session-password-hash-preservacao` | `545944a2badab73f2f8fb576c24707900e0d7a28` | handoff-96-session @ae395c348e | 1 (handoff doc v7d057af — cobre também handoff-76-outbox, handoff-11-swarm-schema, handoff-59-drift-monitor, wt-37-c1, wt-31-residual, wt-onda-044? não: onda-044 usa v535a) |
| 12 | `onda-021/p2-integracoes-preservacao` | `d824dd7e7429e2e1d00db5038bfbe228cf5fbbc3` | onda-021-p2/wt-integracoes @ecacbde607 | 4 (worker-core/ia/mercado/prospecting.ts variantes) |
| 13 | `onda-023/p2-cobertura-preservacao` | `485e0acf64692bd482c26b79e3a53fab85e8333f` | onda-023-p2/wt-cobertura @9d35263967 | 8 (.pilot-stryker-p2 completo incl. reports mutation — regenerável mas preservado) |
| 14 | `onda-029/waivers-preservacao` | `2311e62030e4f09a965d2a9dfa68634f239a843a` | onda-029-waivers @04a6b5d2a3 | 2 (npm-audit-onde29.json, npm-audit-t01.json) |
| 15 | `onda-034/t02-reativar-integrar-preservacao` | `cf044689bc5345565ce966800182ba5ce1c1771a` | onda-034-t02 @2f7feeaa2c | 5 (workers.ts, env.ts, whatsapp.service.ts, shutdown.test.ts, worker.ts) |
| 16 | `onda-034/t06-testes-e2e-preservacao` | `7935e08592a2e5d58e8728321e84f54c4b0a8ee2` | onda-034-t06 @2f7feeaa2c | 1 (bitrix-webhook-inbound.consumer.test.ts) |
| 17 | `preservacao/preview-design-v2` | `91387eab62a3b6ed35ecddd45dec0a9ab28065e2` | preview-design-v2 @9dbb4445c9 (detached) | 14 (3 scripts capture-sya, 10 screenshots designlab, spa-server.py) |
| 18 | `agente/102-celula-01-urlparams-preservacao` | `09ed088ae1a23a1996058d2c6168404bb54683b2` | birthub-agente-102 @fb6d5f201e | 1 (run report celula-01 urlparams) |
| 19 | `agente/09-audit-onda3-preservacao` | `d88cbf8f99c3c65c0e35df3072e8d7f21dac5708` | wt-09-audit-onda3 @b371e8d3c0 | 9 pareceres Silas/09 |

## 2. Classe A — já preservado (só registro)

- `squads/squad-00/wt-04-env`, `squad-40/wt-44-contracts`, `squad-60/wt-60-voice`, `squad-90/wt-96-sessions`: 0 arquivos não preservados.
- Conteúdo idêntico coberto pelos commits acima: setup_local_server_user e bh-audit-a08 compartilham docs (via #10/#11); handoff-11/59-drift-monitor/wt-31-residual/wt-37-c1 compartilham handoff doc v7d057af (via #11) e v535a (via #10); onda-044-candidata (v535a via #10); wt-integracoes docs/testes (via #10/#11); C:/ e D:/ apontam para o mesmo repo (git-common-dir idêntico) — duplicatas C: de wt-50-dailyplan e wt-42-stages cobertas por #2/#4.
- ~50 worktrees da lista restante com `files=0 missing=0` (limpas ou só sujeira ignorada).

## 3. Classe C — lixo regenerável (não commitado)

- `squads/squad-40/wt-42-stages`: 1.786 arquivos `node_modules.partial-audit/**`.
- Arquivo-lixo `" else    echo MISSING:"` (unicode spaces) em parallel_task_force_worktrees.
- `.audit-probe/` em `audit-09-213562c` (worktree de auditoria — excluída de commits por regra; 2 arquivos stub).

## 4. Classe D — dúvida/segredo/PII → LISTA PARA O HUMANO

1. **`docker-compose.yml` variantes com portas expostas** (`6379:6379`, `7700:7700`, `9000:9000`, `4000:4000`, `11434:11434` sem bind 127.0.0.1) — reverte o hardening de portas. Presentes em: `handoff-72-75-meetings`, `handoff-78-finops`, `onda-037-catalogo21/wt-37-c1`, `squads/squad-40/wt-42-stages`, `squads/squad-00/wt-02-harness`, `squads/squad-00/wt-integracao`, `squads/squad-40/wt-integracao`. Hashes sob demanda.
2. **`seed_users.ts`** (versão local com e-mails reais: marcelo.nascimento@, kaue.oliveira@, joao.reis@birthhub360.com.br, marcelinmark@gmail.com) + `Iniciar/Parar-Servidor-BirthHub360.bat`, `iniciar-servidor.bat`, `docker-compose.postgres-local.yml`, `playwright.config.ts`, `.prettierignore` — cópias locais stale dos mesmos worktrees acima. Conteúdo provavelmente obsoleto, mas contém PII → não commitado.
3. **Anomalia de deleções staged em massa**: `handoff-72-75-meetings`, `handoff-78-finops`, `handoff-11-swarm-schema`, `wt-37-c1`, `wt-integracoes`, `setup_local_server_user`, `bh-audit-a08` e afins apresentam ~12.833 paths com `D ` staged + arquivos recriados untracked — padrão de operação git abortada/corrupção de índice, não trabalho deliberado. Humano deve decidir se as deleções staged devem ser descartadas.
4. `wt-onda-020-seguranca`: **varredura INCONCLUSIVA** — `git status`/`ls-files` excederam 600s duas vezes (worktree patológica; possivelmente mesmo problema de índice). Requer inspeção manual antes da limpeza B2b.

## 5. Incidentes do processo

- 21:24 — `.git/config` corrompido por processo externo (`autocrlf = core.eol`, boolean inválido) derrubou todos os comandos git do repo por ~10min. Reparado removendo a linha (volta ao default do sistema `autocrlf=true`). 3 varreduras afetadas foram refeitas.
- Disco D: a 98% (~5GB livre) — motivou commits via plumbing sem checkout para a maioria das branches.

## 6. Pendências para o humano antes da limpeza B2b

- Revisar classe D (item 4) — nada foi commitado nem apagado.
- ~~`wt-onda-020-seguranca` precisa de varredura manual.~~ **RESOLVIDO na retomada de 2026-12-01** (ver §7).
- Worktrees excluídas por regra (onda-029-pii-logs, audit-09-*, correções do dia) não receberam commits.
- Lock MISSAO_ATIVA-ONDA-035-PRESERVACAO-FINAL: ver status no arquivo.

## 7. Retomada 2026-12-01 — resolução da pendência `wt-onda-020-seguranca`

Ordem do orquestrador humano: "retomar a preservação, em série". Escopo da retomada: **somente** o item inconclusivo do relatório (a varredura das demais ~157 worktrees já estava concluída e nenhuma nova escrita foi detectada nas fontes).

**Worktree:** `D:/Github/Birthub-360-worktrees/wt-onda-020-seguranca` — branch `chore/onda-020-security-suite` @ `213562c95b454a6ec550b4c6c2715990cfb87735` (commit "chore(onda-020): security suite oficial, Security Gate no CI e allowlist gitleaks classificada", 2026-11-28).

**Causa do timeout anterior:** worktree registrada como `locked` com motivo `initializing` (lock stale de um `git worktree add` interrompido em 28/11) + disco D: a 98% na época. Nesta retomada o disco está a 51% (232 GB livres).

**Varredura executada (read-only, em série):**
- `git ls-files --others --exclude-standard` → **0 arquivos** não rastreados.
- `git ls-files --others -i --exclude-standard --directory` → **0 diretórios** ignorados não rastreados.
- `git diff --name-only HEAD` → **0 diferenças** (staged + unstaged vs HEAD).

**Veredito: classe A/LIMPA — nada a preservar.** O trabalho da worktree já está integralmente commitado em `213562c95b` (que é a base do parecer REPROVADO do Agente 09 e da correção posterior `523799c55d` na branch `chore/onda-020-security-suite-failopen`). Nenhum commit novo criado.

**Observação para o humano (não executado — remoção de lock está fora do mandato):** a worktree segue `locked` ("initializing", stale desde 28/11). `git worktree unlock` ou `git worktree remove` ficam para a deliberação B2b.

**Pendências remanescentes da ONDA-035:** somente a classe D (§4) — lista do humano. Preservação de working trees: **CONCLUÍDA**.
