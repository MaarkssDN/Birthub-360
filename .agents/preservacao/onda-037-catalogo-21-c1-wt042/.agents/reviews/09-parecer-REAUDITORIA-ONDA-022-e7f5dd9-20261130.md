# Parecer 09 — REAUDITORIA · ONDA-022 HEAD `e7f5dd9a5a` (onda-022/p2-privacidade)

- MISSÃO: AGENTE-09-20261130-REAUDITORIA
- Objeto: `e7f5dd9a5a72c4bee05c27ae3c83357c34f4ae5b` (HEAD de `onda-022/p2-privacidade`;
  delta auditado = `4cd9304c04..e7f5dd9a5a`: `d9ea45cefe` fmt LeadUseCases + `e7f5dd9a5a` fmt whatsapp)
- Auditor: 09-Silas · Data: 2026-11-30
- Worktree: `D:\Github\Birthub-360-worktrees\audit-09-4cd9304` (checkout detached para o SHA exato)

## Veredito: APROVADO COM RESSALVAS

O delta de formato está correto e toda a evidência coletável passa; a **única ressalva é uma
limitação de infraestrutura**: os 3 testes de integração whatsapp (`tests/integration/whatsapp-*.test.ts`)
não puderam ser executados porque o container `birthhub_postgres` está degradado
(ver §Limitações). Não é reprovação do objeto — é evidência incompleta que deve ser
complementada quando o banco voltar.

## Evidências

1. **Diff do delta** — `git diff 4cd9304c04..e7f5dd9a5a`: 3 arquivos, +3/−11:
   - `LeadUseCases.ts`: mesmo fix de `90eec7a5a7` (`git diff` entre os dois commits no arquivo → vazio);
   - `whatsapp.service.ts`: junção de `withTimeout(sock.sendPresenceUpdate(...))` em uma linha;
   - `whatsapp.service.send.test.ts`: mock `isWithinCadenceBusinessWindow` em uma linha.
   Tudo reflow de linha — formatação pura.
2. **format:check** — `npx biome format src` no SHA: `Checked 2428 files … No fixes applied.`
   **exit 0 — árvore inteira limpa** (biome 2.5.14).
3. **Testes whatsapp (escopo unitário)** — `vitest run -c vitest.unit.config.ts whatsapp`:
   **14 arquivos / 77 testes, todos PASS**, incluindo os arquivos tocados:
   `whatsapp.service.send.test.ts` 6/6, `whatsapp.service.test.ts` 12/12,
   `whatsappMessage.service.test.ts` 13/13, `whatsapp.service.lock.test.ts` 7/7,
   `WhatsAppChatPanel.test.ts` 3/3, `baileys.client.test.ts` 3/3, `useRedisAuthState.test.ts` 3/3,
   mais filas/copiloto/rotas whatsapp relacionadas.
4. **Typecheck** — `npm run typecheck` (tsc --noEmit, heap 8GB) no SHA: **exit 0, zero erros**.
   → O achado transversal "`0ad803184c` quebra tsc sozinho" **não se reproduz** neste HEAD
   (o commit `4cd9304c04` "restaurar businessWindow" aparentemente sanou a quebra).
5. **Gitleaks** — `gitleaks git --log-opts="4cd9304c04..e7f5dd9a5a"`: 2 commits, ~295 bytes,
   **no leaks**.

## Limitações (explícitas)

- **Testes de integração whatsapp não executados**: `tests/integration/whatsapp-message-tenant-isolation.test.ts`,
  `whatsapp-optout-gating.test.ts`, `whatsapp-signal-worker-tenant-context.test.ts`.
  Causa: `birthhub_postgres` (localhost:5434) está UP/healthy mas o volume retorna
  `could not open file "base/16384/2601": Read-only file system` e `docker exec … psql`
  falha com `Input/output error`. O `prepare-integration-env.js` não conseguiu criar
  `prospectordb_test`. **Infra compartilhada degradada — afeta todos os agentes; recomendo
  escalonamento ao Agente 00/humano (provável disco da VM Docker ou volume corrompido).**
  Os números anteriores (272/272, 214/214+69/69) não puderam ser reproduzidos neste ambiente.
- Não re-executei a suíte unitária completa da branch (fora do delta); o delta é format-only
  e o tsc global está verde.

## Pendências

- Quando o Postgres voltar: rodar `npm run test:integration` filtrado a `whatsapp` (ou os 3
  arquivos citados) neste SHA para fechar a evidência — dono sugerido: 05-Luma ou reauditoria
  pontual do Agente 09.
- Publicação/merge exige decisão humana.
