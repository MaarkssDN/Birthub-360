# DIAGNÓSTICO — Saúde do `.git` e worktrees · Agente 00 · 2026-11-30

Missão AGENTE-00-P2, tarefa T05. **DIAGNÓSTICO E PROPOSTA SOMENTE — nada foi executado/removido.** Aguarda aprovação humana.

## 1. Locks stale no `.git` principal

| Arquivo | Tamanho | Idade | Diagnóstico |
|---|---|---|---|
| `D:\Github\Birthub-360\.git\AUTO_MERGE.lock` | 0 bytes | 2026-11-29 22:29 | Órfão de merge automático abortado. Nenhum processo `git.exe` rodando na verificação. |
| `D:\Github\Birthub-360\.git\packed-refs.lock` | 0 bytes | 2026-11-29 22:29 | Órfão de `git pack-refs`/fetch interrompido. Idem. |

**Proposta**: remover os 2 arquivos (após re-confirmar que nenhum processo git está ativo — `Get-Process git` vazio). São locks de operação já encerrada; o risco de remoção é nulo, o risco de mantê-los é falha silenciosa em qualquer `git fetch`/`merge` futuro.

## 2. Worktrees `locked` — 15 encontradas

Comando: `git worktree list --porcelain` → atributo `locked`.

| Worktree | Lock | Avaliação |
|---|---|---|
| `handoff-59-drift-monitor` | initializing | **ATIVA para PEND-171** — ver T02. O lock `initializing` não impede `git status`/commits internos, mas bloqueia `git worktree repair/prune`. Avaliar `git worktree unlock` antes ou usar Opção B do handoff (worktree nova). |
| `onda-029-pii-logs` | "ONDA-029 pii-logs executor session" | **LEGÍTIMO** — sessão de executor possivelmente ativa. Não tocar. |
| `onda-020-p2/wt-security`, `onda-023-p2/wt-cobertura`, `onda-037-catalogo21/wt-37-c1`, `onda-031-mobile/wt-31-residual`, `wt-onda-020-seguranca`, `candidata-integrada-20261129`, `handoff-11-swarm-schema`, `handoff-76-outbox`, `handoff-96-session`, `squads/squad-30/wt-aurora-v32`, `Birthub-360-wt-recuperacao`, `Temp/bh-audit-a08`, `.gemini/antigravity/.../setup_local_server_user` | initializing | **STÁLEIS** — criação nunca concluída ou lock abandonado. Conteúdo já commitado nas branches finais (verificado nos relatórios P2) ou worktree descartável de auditoria. |

**Proposta** (por item, após confirmação humana por lote):
1. Para cada worktree `locked initializing` cujo conteúdo já está commitado/preservado: `git worktree unlock <path>` e depois `git worktree remove <path>` (ou `git worktree repair` se o diretório físico estiver íntegro e houver trabalho não commitado).
2. `git worktree prune` para limpar entradas administrativas de worktrees cujo diretório já não existe.
3. Manter `onda-029-pii-logs` e `handoff-59-drift-monitor` (até PEND-171 resolver) bloqueadas.

## 3. Worktrees index-only / sparse / com deleções staged (padrão defeituoso da P2)

| Worktree | Defeito | Risco | Reparo proposto |
|---|---|---|---|
| `onda-021-p2/wt-integracoes` | index-only + ~12.832 deleções staged + sparse | **ENTREGÁVEL 021 SÓ EXISTE AQUI** — risco de perda total | **NÃO REPARAR** — transplantar via handoff T01 e preservar intacta até parecer do 09 |
| `handoff-59-drift-monitor` | branch @ ae395c348e, arquivos do fix não commitados, lock initializing | PEND-171 sem commit | Handoff T02 (Opção A ou B conforme health gate) |
| `onda-022-p2/wt-privacidade` | sparse-checkout revertia fixes durante execução | já contornado pelo executor (commit 4cd9304c04 íntegro) | Após confirmar `git status` limpo, `git worktree remove` normal |
| Demais worktrees P2 (018, 019, 020, 023, 024) | locks initializing + node_modules possivelmente corrompidos | nenhum conteúdo pendente (todos com SHA final) | unlock + remove em lote, após T04/T08 |

## 4. node_modules corrompidos

Identificados na P2: `onda-021-p2/wt-integracoes` (TAR_ENTRY_ERROR no `npm ci`), `handoff-59-drift-monitor`, worktrees de auditoria temporárias.

**Proposta**: node_modules NUNCA é commitado nem reparado in-place em worktree frágil — sempre `npm ci` limpo na worktree nova. Worktrees antigas com node_modules quebrado devem ser removidas junto com a worktree (o diretório inteiro vai embora).

## 5. Dívida estrutural: 160 worktrees

`git worktree list` retorna 160 entradas. A proliferação é a causa-raiz dos locks stale, index-only e custo de provisionamento. **Proposta de longo prazo** (deliberação separada): política de TTL de worktree (remover 24–48h após lock ENCERRADA + conteúdo preservado), e health gate obrigatório antes de QUALQUER despacho (já normatizado no RUNBOOK e AGENTE-00 V5.4 — falta enforcement).

## Sequência sugerida de execução (após aprovação)

1. Remover `AUTO_MERGE.lock` + `packed-refs.lock` (verificar `Get-Process git` vazio antes).
2. `git worktree unlock` nas 13 worktrees `initializing` obsoletas → `git worktree remove` (conteúdo já commitado).
3. `git worktree prune`.
4. Avaliar `handoff-59-drift-monitor` conforme resultado do T02.
5. Manter `onda-029-pii-logs` intocada.

## Atualização 30/11 15:31 (Agente 00)
B2a CUMPRIDO 30/11 15:29: packed-refs.lock e AUTO_MERGE.lock (0 bytes, 29/11 22:29) removidos PELO HUMANO (registro: C:\Users\Marcelo\Desktop\MARCELO\V5\_registro-remocao-locks-30-11.txt); Agente 00 confirmou ausência às 15:31 e não removeu nada. Health gate em handoff-59-drift-monitor (ae395c348e) segue REPROVADO por motivo próprio: index-only (sem package.json/src), 12.833 deleções staged, .git/worktrees/handoff-59-drift-monitor/index.lock + locked (initializing), sem node_modules -> PEND-171 deve usar a Opção B (worktree nova); nada removido. B2b continua condicionado.
