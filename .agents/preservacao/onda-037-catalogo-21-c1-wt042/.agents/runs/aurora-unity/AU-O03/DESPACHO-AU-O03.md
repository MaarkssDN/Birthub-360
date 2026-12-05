# AU-O03 — Fase 1A — Fundação de tokens — Registro de despacho (Agente 00)

- **Missão:** B360-MISSAO-AURORA-001 (AURORA UNITY) · **Onda:** AU-O03 · **Modo:** EXEC
- **Gate de entrada:** GATE A1 registrado no lock em 2026-12-04 18:06 -03 ("AUTORIO A FASE 1"); ordem humana nesta sessão (2026-12-05): "já execute as ondas com os subagentes".
- **Coordenador:** Agente 00 (Claude Code Desktop) · **Git/CI:** 94 — Tess (papel exercido pela sessão 00, sem push) · **Auditoria:** 09 — Silas (subagente independente, sem escrita em código)
- **Base:** `origin/main` = `1aaebb82bc86bbafe7c1104cb9ddc3c7b14da2b3`
- **Integração local:** branch `Claudinho/aurora-unity-b360-orchestration-85fc1d` (worktree `D:\Github\Birthub-360\.claude\worktrees\fervent-mccarthy-374384`)
- **Dependências:** `npm ci` isolado na worktree de integração (lockfile do SHA base); cada slot usa junction somente-leitura para esse `node_modules` (proibido `npm install/ci` nos slots).
- **NO-GO global:** vigente — sem push, merge em main, deploy, exclusão de arquivos, waivers ou afrouxamento de thresholds.

## Alocação de slots (agentes reais; arquivos de escrita disjuntos)

| Slot | Agente | Branch / worktree | Escrita exclusiva | Proibido |
|---|---|---|---|---|
| S01 Duplicidade tokens TS (itens 1–2) | 34 — Ari | `agente/34-aurora-o03-s01-color-utils` · `D:\Github\Birthub-360-worktrees\aurora-unity\o03-s01-color-utils` | `src/lib/color-utils.ts` (sem dono na matriz → atribuído pelo 00 nesta onda), `tests/unit/lib/color-utils.test.ts` (ou co-localizado), `src/features/voice-hub/components/{tokens.ts,tokens.test.ts}`, `src/features/voice-hub/components/design-system/{tokens.ts,tokens.test.ts}` (domínio do 65, co-autorizado pelo 00; 65 está na mesma onda e não toca esses 4 arquivos) | excluir arquivos (BLQ-AU-02); demais arquivos de voice-hub |
| S02 Voice Hub (itens 3–7) | 65 — Lena | `agente/65-aurora-o03-s02-voice-hub` · `...\o03-s02-voice-hub` | `src/features/voice-hub/{ui,components,pages,store,hooks,lib,api}/**` EXCETO os 4 arquivos de tokens do S01 | `voip/**` (61), `recording/**`/`infra/**` (62), `transcription/**` (63), `commands/**` (64), `index.ts`/`types.ts` (60) |
| S03 Classes arbitrárias (item 11) | 33 — Célia | `agente/33-aurora-o03-s03-classes-arbitrarias` · `...\o03-s03-classes-arbitrarias` | `src/components/ui/**` e `src/styles/**` (somente migrações com equivalência exata comprovada) EXCETO `semanticTokensValidator.ts` e `globals.css`; artefato `S03-mapa-classes-arbitrarias.md` | `globals.css` (alteração só via proposta), voice-hub |
| S04 Validador semântico (item 17) | 03 — Nina | `agente/03-aurora-o03-s04-validador-semantico` · `...\o03-s04-validador-semantico` | `src/components/ui/semanticTokensValidator.ts` (co-autorizado c/ 33), `tests/architecture/**` (domínio do 03), teste unitário do validador, baseline datado | `.github/workflows/**` (proposta para Tess), `package.json` (proposta para 00) |

**Reservados ao 00/Tess (nenhum slot edita):** `src/styles/globals.css`, `package.json`, lockfiles, `.github/workflows/**`, `prisma/**`, `server.ts`.

## Critérios de aceite da onda (obrigatórios)

1. Cada slot entrega T01–T08 com status (IMPLEMENTADO / TESTADO / NÃO EXECUTADO / BLOQUEADO) e evidência (arquivo:linha, comando, exit code).
2. Zero mudança de comportamento não declarada; equivalência testada (positivo e negativo) onde há extração/migração.
3. `npx tsc --noEmit` (via `npm run typecheck`), `npm run lint` e testes unitários da área verdes na integração — falhas pré-existentes identificadas por comparação com a base.
4. Nenhum arquivo excluído; nenhum waiver; nenhum threshold afrouxado; nenhum conteúdo inventado para itens 8–10, 18, 30.
5. Parecer do Agente 09 — Silas sobre o SHA integrado.

## Status

| Slot | Despacho | Handoff | Integração | Auditoria |
|---|---|---|---|---|
| S01 | pendente | — | — | — |
| S02 | pendente | — | — | — |
| S03 | pendente | — | — | — |
| S04 | pendente | — | — | — |
