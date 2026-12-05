# HANDOFF — Agente 00 → EXECUTOR · Transplantação ONDA-021-P2 (RISCO DE PERDA)

- Data: 2026-11-30 · Origem: missão AGENTE-00-P2, tarefa T01
- Prioridade: MÁXIMA — entregável verificado existe só como working tree não commitada
- Objeto de risco: `D:\Github\Birthub-360-worktrees\onda-021-p2\wt-integracoes` (branch `onda-021/p2-integracoes` @ `ecacbde607`)

## Por que este handoff existe

A ONDA-021-P2 concluiu com 237/237 testes verdes, tsc e biome limpos, mas **sem commit**: a worktree é index-only com ~12.832 deleções staged pré-existentes. As correções vivem apenas como arquivos alterados/untracked na working tree. A worktree original é frágil e intocável.

## TRAVAS DURAS sobre a worktree original

PROIBIDO em `wt-integracoes`: `git add -A`, `git reset --hard`, `git checkout`, `git clean`, `git stash`, qualquer comando que mexa no índice. Permitido somente leitura (`git status`, `git diff`, `git log`, hash de arquivos). A worktree original fica **intacta** até o novo SHA estar commitado e auditado.

## Procedimento (copiado do RUNBOOK §4 — APOIO\RUNBOOK-AMBIENTE-WINDOWS-WORKTREES.md)

1. **Lock próprio**: crie `.agents/MISSAO_ATIVA-ONDA-021-TRANSPLANTE.md` (regime EXECUÇÃO, escopo = somente esta transplantação, expiração +4h). O lock `MISSAO_ATIVA-ONDA-021-P2.md` está ENCERRADA — não o reabra; este é um lock novo.
2. **Manifesto (só leitura na worktree frágil)**:
   - `git -C <wt-integracoes> status --porcelain --untracked-files=all` → liste TODOS os caminhos alterados/não rastreados relevantes ao entregável.
   - ATENÇÃO: a saída inclui as ~12.832 deleções staged pré-existentes do formato index-only — **elas NÃO fazem parte do entregável**. O entregável são somente os arquivos que o relatório da 021 lista (ver abaixo) mais o que o `git status` revelar como modificação real de conteúdo (não deleção em massa).
   - Gere manifesto SHA-256 de cada arquivo do entregável: `Get-FileHash -Algorithm SHA256` (PowerShell) ou `certutil -hashfile`.
3. **Worktree NOVA e normal** (não reutilizar a frágil):
   - `git worktree add D:\Github\Birthub-360-worktrees\onda-021-p2\wt-integracoes-v2 -b onda-021/p2-integracoes-transplante ecacbde607` (branch nova a partir do SHA base da onda; a branch `onda-021/p2-integracoes` está presa na worktree frágil — não tente reusá-la).
   - Rode o health gate (`D:\44 ONDAS BIRTHUB 360\APOIO\worktree-health.sh`) antes de trabalhar.
4. **Cópia cirúrgica**: copie APENAS os caminhos do manifesto para a worktree nova. Confira SHA-256 de cada arquivo copiado contra o manifesto — divergência = pare e reporte.
5. **Stage por lista explícita**: `git add -- <cada caminho>` individualmente. PROIBIDO `git add -A`/`git add .`.
6. **Verificação**: `npx tsc --noEmit` + vitest direcionado nos arquivos tocados (a suíte de referência: os 22 arquivos/237 testes do relatório `.agents/runs/20261130-onda-021-p2-relatorio.md`). node_modules próprio da worktree nova (`npm ci` se necessário; nunca junction com o checkout principal).
7. **Commit** na branch `onda-021/p2-integracoes-transplante`, mensagem seguindo a convenção do repo (ver `git log`), citando ONDA-021-P2 e transplantação.
8. **Fechamento**: relatório em `.agents/runs/20261130-onda-021-transplante-relatorio.md` com manifesto, SHA novo, evidências; lock ENCERRADA. O Agente 09 audita o SHA final (handoff separado já emitido).

## Conteúdo esperado do entregável (do relatório 021 — confirmar contra o manifesto)

- `worker.ts`, `worker-extracoes.ts`, `src/bootstrap/workers.ts` — registro do consumer `bitrix-webhook-inbound`
- `tests/unit/architecture/worker-registry-parity.test.ts` — glob recursivo
- `src/features/prospecting/services/enrichment.service.ts` — rewiring CNPJ fail-closed
- `src/lib/integrations/erp/cnpj.service.ts` — validação de dígito verificador
- `src/features/ai-voice/server/autonomousSdr.service.ts` + `src/shared/contracts/autonomousSdr.contract.ts` — fim de IDs fabricados
- `src/features/integrations/bitrix/service/hubTasks.service.ts` + `hubTasks.routes.ts` — listagem/toggle com autorização
- Testes prospecting/autonomousSdr/reconciliacao/onda03E2E atualizados

## Dependências registradas (não executar sem autorização)

- `worker.ts`/`worker-extracoes.ts`/`src/bootstrap/workers.ts` são entrypoints compartilhados — ondas que registrem workers devem rebasar.
- Pendências futuras da 021 (replay de fila, inventário Redis, contagem CNPJs, eventos `fallback-event-%`) exigem autorização e ambiente real — fora desta transplantação.

## Evidência de origem

- Relatório: `.agents/runs/20261130-onda-021-p2-relatorio.md`
- Consolidado da fase: `.agents/runs/20261130-fase-p2-relatorio-consolidado.md` (bloqueio #1)
