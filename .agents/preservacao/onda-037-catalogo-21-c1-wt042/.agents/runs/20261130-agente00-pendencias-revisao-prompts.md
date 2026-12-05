# PENDÊNCIAS DA REVISÃO DE PROMPTS — consolidação e coordenação · Agente 00 · 2026-11-30

- Lock: `.agents/MISSAO_ATIVA-AGENTE-00-20261130-PENDENCIAS.md` (COORDENAÇÃO)
- Pedido: orquestrador humano, via sessão "Verificação de prompts da pasta"
- Nada foi executado nos repositórios nesta missão: nenhum merge, push, commit, remoção de lock do git nem alteração de worktree.

## 0. Fatos verificados em leitura (30/11, ~15:20)

| Fato | Evidência |
|---|---|
| `packed-refs.lock` e `AUTO_MERGE.lock` existem em `D:\Github\Birthub-360\.git` (0 bytes, 29/11 22:29) | `ls -la .git/*.lock` |
| Com eles, o `worktree-health.sh` reprova QUALQUER worktree (verificação 6) | leitura do script |
| Havia um `git.exe` em execução às 15:20 (PID 22572) | `tasklist` — antes de remover os locks, confirmar que não é uma operação no Birthub-360 |
| Os SHAs citados existem no repositório: ecacbde607, ae395c348e, 0856385a34, 32a3b99ff7, 213562c95b, 4cd9304c04, 9d35263967, 4a0c45071a | `git rev-parse --verify` |
| `MISSAO_ATIVA-ONDA-021-P2.md` está **ENCERRADA** (15:05), embora o entregável não esteja commitado | o lock diz isso; a entrada v3.6 do estado global diz "permanece EM_EXECUCAO" (divergência) |
| Não existe ainda lock de transplante da 021 nem do PEND-171 | `ls .agents/MISSAO_ATIVA-*` |
| Inventário: as linhas **PEND-171 e PEND-173** ficaram com 11 campos (vírgula sem aspas no resumo), introduzidas pela edição da sessão P2 às 15:15 | parser estrito |
| Manifesto `_MANIFESTO_SHA256.txt` voltou a ficar desatualizado: 10, 29 e 38 mudaram depois da regeneração das 14:58 | horários dos arquivos |
| Agent Bus `:4100` fora do ar | `curl localhost:4100` sem resposta |

## A1. Prompt pronto — Executor da ONDA-021 (transplante + commit)

**Executor designado:** 50 — Atlas, coordenador de integrações e dono da frente D (ONDA-021). Os entrypoints de worker são compartilhados com o 23 — Pina, que só precisa ter ciência.
**Quem abre:** o humano, numa sessão NOVA com shell, git e escrita (Claude Code ou Devin Desktop), nomeada "50 — Atlas · Transplante 021". O 00 abre se você ordenar.
**Depende de:** B2a, a remoção dos 2 locks do `.git`. Sem isso, o PASSO 0B reprova e o executor para.

```
Você é o Agente 50 — Atlas. Leia AGENTS.md e .agents/prompts/50-integracoes-bitrix/50-papel-especifico.md antes de planejar.
MISSÃO: ONDA-021 — TRANSPLANTE + COMMIT do entregável P2 (risco de perda). Regime EXECUÇÃO. Repo D:\Github\Birthub-360.
Método obrigatório: .agents/handoffs/00-para-executor-021-transplantacao.md + D:\44 ONDAS BIRTHUB 360\APOIO\RUNBOOK-AMBIENTE-WINDOWS-WORKTREES.md §4. Leia os dois inteiros antes de agir.

PASSO 0 — LOCK (antes de qualquer ação): crie .agents/MISSAO_ATIVA-ONDA-021-TRANSPLANTE.md (EXECUÇÃO; escopo = só esta transplantação; worktree D:\Github\Birthub-360-worktrees\onda-021-p2\wt-integracoes-v2; branch onda-021/p2-integracoes-transplante; base ecacbde607; expira +4h; status EM_EXECUCAO). Se já existir EM_EXECUCAO com atividade <2h: PARE e avise o Agente 00. NÃO reabra MISSAO_ATIVA-ONDA-021-P2.md.

PASSO 0B — HEALTH GATE E CONTRATO:
a) Se existir D:\Github\Birthub-360\.git\packed-refs.lock ou AUTO_MERGE.lock: PARE, registre no checkpoint e avise o 00. Você nunca remove locks do git.
b) Worktree frágil D:\Github\Birthub-360-worktrees\onda-021-p2\wt-integracoes: SOMENTE leitura (status, diff, log, hash). Proibido add -A, reset, checkout, clean, stash. Ela é index-only (não passa no gate por definição) e fica INTACTA até o 09 aprovar o SHA novo.
c) git worktree add D:\Github\Birthub-360-worktrees\onda-021-p2\wt-integracoes-v2 -b onda-021/p2-integracoes-transplante ecacbde607 ; npm ci NELA (nunca junction). Depois rode bash "D:\44 ONDAS BIRTHUB 360\APOIO\worktree-health.sh" <wt-integracoes-v2> ecacbde607. Só prossiga com APROVADO.
d) Situação carimbada (30/11): o entregável é a lista do handoff (worker.ts, worker-extracoes.ts, src/bootstrap/workers.ts, worker-registry-parity.test.ts, enrichment.service.ts, cnpj.service.ts, autonomousSdr.service.ts + contract, hubTasks.service.ts + routes, testes atualizados), conferida com o git status da frágil e SEM as ~12.832 deleções staged. Se divergir, pare e avise o 00.
e) Contrato: só encerre o lock com o entregável COMMITADO na branch nova (git add -- <caminho>, um a um; nunca -A nem .). Sem push, merge, deploy, force-push, reset, clean, prune, gc.

EXECUÇÃO: manifesto SHA-256 → cópia cirúrgica → conferir hashes (divergência = pare) → add por lista → npx tsc --noEmit + vitest dos 22 arquivos/237 testes do relatório .agents/runs/20261130-onda-021-p2-relatorio.md → commit citando "ONDA-021-P2 transplante".
ENTREGA: .agents/runs/20261130-onda-021-transplante-relatorio.md (manifesto, SHA novo, comandos e saídas); checkpoints em .agents/runs/20261130-onda-021-transplante-<n>.md; lock ENCERRADA; avise o Agente 00 com o SHA. Você não audita o próprio código: o 09 audita o SHA final.
```

## A2. Prompt pronto — Executor do PEND-171 (drift monitor)

**Executor designado:** 59 — Ruy, dono do handoff-59 e responsável por reconciliação e drift de sync.
**Quem abre:** o humano, numa sessão NOVA com shell, git e escrita, nomeada "59 — Ruy · Commit PEND-171". Pode rodar em paralelo com a A1, porque os arquivos são disjuntos.
**Depende de:** B2a.

```
Você é o Agente 59 — Ruy. Leia AGENTS.md e .agents/prompts/50-integracoes-bitrix/59-papel-especifico.md antes de planejar.
MISSÃO: PEND-171 — COMMIT do fix do drift monitor (hoje só em working tree). Regime EXECUÇÃO. Repo D:\Github\Birthub-360.
Método obrigatório: .agents/handoffs/00-para-executor-pend171-drift-monitor.md + RUNBOOK §4 (D:\44 ONDAS BIRTHUB 360\APOIO\RUNBOOK-AMBIENTE-WINDOWS-WORKTREES.md).

PASSO 0 — LOCK: crie .agents/MISSAO_ATIVA-PEND171-DRIFT-MONITOR.md (EXECUÇÃO; escopo = só este commit; expira +4h; status EM_EXECUCAO). Se já existir EM_EXECUCAO com atividade <2h: PARE e avise o 00.

PASSO 0B — HEALTH GATE E CONTRATO:
a) Se existir D:\Github\Birthub-360\.git\packed-refs.lock ou AUTO_MERGE.lock: PARE e avise o 00 (você nunca remove locks do git).
b) Rode bash "D:\44 ONDAS BIRTHUB 360\APOIO\worktree-health.sh" D:\Github\Birthub-360-worktrees\handoff-59-drift-monitor ae395c348e.
   - APROVADO → Opção A: commit direto em handoff/59-drift-monitor-bitrix.
   - REPROVADO (index-only, node_modules corrompido, lock "initializing" impedindo a operação) → Opção B: git worktree add <nova> -b handoff/59-drift-monitor-bitrix-v2 ae395c348e, npm ci nela, gate APROVADO, copiar os arquivos e conferir hashes. NÃO repare a worktree original.
c) Situação carimbada (30/11): o entregável são 3 arquivos — src/features/integrations/bitrix/service/driftScan.ts, .../jobs/bitrixDriftScan.worker.ts, .../service/__tests__/driftScan.test.ts. Se o git status mostrar mais arquivos, LISTE e avise o 00 antes de incluir.
d) REGRA: commit por LISTA EXPLÍCITA (git add -- <cada caminho>). NUNCA git add -A nem git add .
e) Contrato: só encerre o lock com o fix COMMITADO. Sem push, merge, deploy, force-push, reset, clean, prune, gc. Não toque outras worktrees (onda-029-pii-logs é proibida).

EXECUÇÃO: manifesto SHA-256 → add por lista → driftScan.test.ts + suítes bitrix relacionadas + npx tsc --noEmit → commit citando PEND-171.
ENTREGA: .agents/runs/20261130-pend171-drift-monitor-relatorio.md (opção A/B escolhida, manifesto, SHA, comandos e saídas); lock ENCERRADA; avise o 00 com o SHA. O 09 audita o SHA final.
```

## A3. Prompt pronto — Agente 09 (lote de pareceres P2 + ONDA-037)

**Quem abre:** o humano, numa sessão NOVA chamada "09 — Silas · Pareceres P2". Use um runtime diferente do dos autores: os executores da P2 rodaram em Devin, então prefira Claude Code. O perfil precisa de shell, git e escrita (escrita SOMENTE em `.agents/reviews/` e `.agents/runs/`).
**Já pode começar** pelos 5 SHAs existentes. Os da 021 e do PEND-171 entram quando A1 e A2 entregarem.

```
Você é o Agente 09 — Silas. Leia AGENTS.md e .agents/prompts/00-governanca-qa/09-papel-especifico.md antes de planejar.
MISSÃO: AUDITORIA INDEPENDENTE — lote de pareceres P2 + ONDA-037. Regime AUDITORIA: somente leitura sobre o objeto auditado; escrita só em .agents/reviews/ e .agents/runs/. Você não corrige código.
Fontes: .agents/handoffs/00-para-09-pareceres-p2.md (tabela SHA a SHA) e .agents/handoffs/00-para-09-auditoria-saneamento-v5.md (item 4a0c45071a). Template: .agents/templates/PARECER_REVIEW.md.

PASSO 0 — LOCK: .agents/MISSAO_ATIVA-AGENTE-09-20261130-PARECERES-P2.md (AUDITORIA; escopo = os SHAs abaixo; +4h; EM_EXECUCAO).
PASSO 0B — Auditoria estática (git show, git diff <base>..<sha>, rev-parse, leitura) roda no repositório sem worktree. Para RODAR TESTES em um SHA, use uma worktree NOVA em detached HEAD naquele SHA, com npm ci próprio e health gate APROVADO (bash "D:\44 ONDAS BIRTHUB 360\APOIO\worktree-health.sh" <wt> <sha>). Se o gate reprovar (ex.: locks em .git), NÃO trabalhe sobre ambiente quebrado: marque a parte de testes como NÃO VERIFICADO e avise o 00. Nunca remova locks.

LOTE (um parecer por SHA, vinculado ao SHA exato):
1. ONDA-018-P2 0856385a34 ≡ ONDA-003 32a3b99ff7: confirme git rev-parse <sha>^{tree} = 290409559b442cb2be9303a0d204818dcc61cad4 nas DUAS; se for igual, um parecer cobre ambas.
2. ONDA-020-P2 213562c95b: audite a suíte em si (a candidata ae395c348e NÃO contém o mecanismo).
3. ONDA-022-P2 4cd9304c04: inclui o port cross-ownership de businessWindow (donos 17/44); registre ciência.
4. ONDA-023-P2 9d35263967.
5. ONDA-037 4a0c45071a (catálogo 21, commit só no checkout principal). Parecer sobre o SHA; isto NÃO autoriza a onda.
6. ONDA-021 transplante: SHA da branch onda-021/p2-integracoes-transplante, QUANDO existir. Nunca audite a working tree frágil.
7. PEND-171: SHA do commit do drift monitor, QUANDO existir.
Para cada um: escopo, diff, testes (ou NÃO VERIFICADO com motivo), segredos/PII no diff (Gitleaks se disponível), achados, decisão (APROVADO | APROVADO COM RESSALVAS | REPROVADO | BLOQUEADO | NÃO VERIFICADO).
ENTREGA: um parecer por SHA em .agents/reviews/09-parecer-<onda>-<sha7>-20261130.md + resumo em .agents/runs/20261130-agente09-pareceres-p2.md; lock ENCERRADA; avise o 00. O parecer não autoriza publicação: cada ref da 036 ainda exige Gitleaks, análise de PII e autorização individual do humano.
```

## A4. V5.4 adotada como padrão

- **Padrão adotado:** a partir de 30/11, todo despacho usa os prompts V5.4 de `D:\44 ONDAS BIRTHUB 360` (TXT/DOCX e APOIO\), com PASSO 0 + PASSO 0B, `worktree-health.sh`, `RUNBOOK-AMBIENTE-WINDOWS-WORKTREES.md` e `TEMPLATE-DELIBERACAO-EM-LOTE.md`. Registrado no estado global v3.7.
- **Fato do health gate:** hoje ele reprova TODAS as worktrees por causa dos 2 locks de 0 bytes do `.git` (29/11 22:29). Nenhum executor deve forçar o gate. A liberação depende de B2a.
- **Avisos:**
  - às 15:20, a única outra sessão listada era "Birthub 360 auditoria forense e consolidação (fork)"; às ~15:30 ela não estava mais alcançável e o envio falhou;
  - a única sessão ativa agora é a que fez o pedido ("Verificação de prompts da pasta"), que recebe esta entrega;
  - as sessões Devin não são alcançáveis daqui e o Agent Bus `:4100` está fora do ar. Por isso o aviso fica registrado aqui e no estado global v3.7, que são o canal de fallback do PROTOCOLO. Toda sessão nova lê o padrão no próprio prompt V5.4.

## A5–A8. Notas atualizadas

| Item | Onde | O que foi registrado |
|---|---|---|
| A5 | `10-INVENTARIO` (nova **PEND-191**, P3, PENDENTE_DE_DECISAO_HUMANA) e estado global v3.7 | O dashboard 33 usa a base `_build` de 28/11 e o `gerar6.py` tem o "17" fixo no card de ondas. Não editar o gerador sem ordem humana. |
| A6 | `ITENS-DO-PROJETO-SEPARADO-AOC.csv` (FATO-A e FATO-B) e nota no `48-RETIRADA-ESCOPO-AOC` | "Verificado em leitura em 30/11 pela sessão de revisão". O Agente 00 não investigou o projeto separado. |
| A7 | `.agents/runs/20261130-onda-025-pre-requisitos.md` (pré-requisito 7) e `17-MAPA` (ONDA-025) | E-01..E-10 mantidas. Novo pré-requisito: parecer do 09 nos SHAs commitados da 021 e do PEND-171. A ONDA-025 NÃO abre sem ordem humana. |
| A8 | `38-REGISTRO` §4 (nota datada) | Mantidos: 018 ≡ 003 com publicação única; 020 já publicada mas a candidata não tem o mecanismo; 022 e 023 candidatas. Cada ref exige parecer do 09 no SHA final, Gitleaks, análise de PII e autorização individual do humano. |

## B. Quadro único — o que depende do humano (ordem sugerida)

| Ordem | Item | Ação humana | Impacto se fizer | Impacto se não fizer |
|---|---|---|---|---|
| 1 | **B2a** — 2 locks do `.git` | Aprovar a remoção de `packed-refs.lock` e `AUTO_MERGE.lock` (0 bytes) depois de confirmar que nenhum `git.exe` está operando no Birthub-360. Às 15:20 havia um `git.exe` ativo, o PID 22572. | Libera o health gate de todas as worktrees e destrava A1, A2 e os testes do 09 | 021 e PEND-171 continuam só em working tree (risco de perda); o 09 só faz auditoria estática |
| 2 | **B5 (segurança P0)** — rotação dos segredos vazados; PEND-027 (Docker 2375 e segundo IP) | Executar no host e nos provedores | Fecha a exposição real; independe do resto e pode correr em paralelo | Risco P0 aberto; vencidos de 30/11 se acumulam |
| 3 | **B1** — locks da fase P1 (003, 005, 007, 033), que vencem às 16:39 | Confirmar que a sessão Devin da P1 está inativa e ordenar o encerramento: 005 por retirada de escopo; 003, 007 e 033 por fase P1 concluída | Locks coerentes; o PASSO 0 das próximas ondas não esbarra em lock órfão | Novas sessões das ondas 003, 007 e 033 param no PASSO 0 |
| 4 | **B4** — Swarm-60 e Swarm-70 | Parar as sessões (D-LOTE-09) | Acaba com commits paralelos sem lock | Divergência e colisão com as ondas formais |
| 5 | **B5 (demais)** — OPENROUTER_API_KEY + modelo Kimi (PEND-190); D-Q Defender (exclusão só de node_modules, builds e caches); merge da 033 após revisar o diff; E2E e checks externos do PR #549; vencidos de 30/11 (PEND-178, 016 a 019, 179/180); dono do financeiro (26-Dália provisória); escopo da ONDA-030; credenciais cloud da 032 | Uma decisão ou ação por item | Destrava a ONDA-007, o app :3024, o PR #549 e as ondas 030 e 032 | Essas frentes ficam bloqueadas |
| 6 | **B6** — app :3024 em `candidata-integrada-20261129` | Confirmar depois do restore do partial clone e da chave do OpenRouter | Ambiente para validar as ondas 009, 016, 027 e 029 e o E2E | Homologação funcional impossível |
| 7 | **B3** — ONDA-037 | Ordem para a linha canônica (opção B: worktree + cherry-pick de 4a0c45071a), só depois do parecer do 09 (A3, item 5) | Inicia o catálogo de 21 módulos (037 → 041) | Catálogo parado; ondas 038 a 043 seguem condicionadas |
| 8 | **B2b** — prune e remoção de worktrees | Só depois de 021 e PEND-171 commitados e do manifesto das 14 worktrees paradas. Não tocar `onda-029-pii-logs` nem `handoff-59-drift-monitor` antes disso | Reduz as 160 worktrees, causa raiz dos defeitos de ambiente | Dívida estrutural continua, sem risco imediato |

## Itens novos para decisão (encontrados nesta missão)

1. **CSVs quebrados de novo pela edição da sessão P2:**
   - inventário: PEND-171 e PEND-173 com 11 campos (vírgula sem aspas no resumo);
   - `17-MAPA`: ONDA-021 com 9 campos (vírgula sem aspas no campo `disponivel`).

   Correção recomendada: a mesma do item 5 (só aspas). Precisa de autorização.
2. **Lock da 021-P2 ENCERRADA sem commit.** Isso contraria o contrato de entrega do PASSO 0B e a frase da v3.6 ("permanece EM_EXECUCAO"). Recomendação: manter como está, porque o lock novo do transplante assume o risco, e registrar a divergência (feito na v3.7).
3. **Manifesto desatualizado de novo** (10, 29 e 38 mudaram depois das 14:58). Recomendação: regenerar no fim do ciclo do dia, depois desta e das próximas missões.
4. **Agent Bus `:4100` fora do ar.** Subir o servidor (`.agents/bus/server.mjs`) seria uma ação nova. Recomendação: decisão humana. Enquanto isso, o registro em arquivo é o canal.
