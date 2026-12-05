- De: 100-Catarina (sessão secundária ONDA-034)
- Para: 72-Ada (Tool Calling e Ferramentas de IA — `src/lib/ai/tools/**`)
- Onda: ONDA-034
- Status: aberto
- Prioridade: alto

## Problema

Split-brain de registry de tools (B-08, ONDA-014 T02 — confirmado ainda presente em 2026-11-29):
`src/lib/ai/tools/registry.ts:25` instancia `new ToolExecutionEngine()` em vez de exportar o
singleton `toolEngine` de `src/lib/voice-runtime/ToolEngine.ts:165`. Resultado: uma tool
registrada via `toolRegistry` fica invisível para `toolEngine.executeTool` usado por
`src/lib/ai/tools/executor.ts:25,81`. O teste `src/lib/ai/tools/__tests__/aiToolRegistry.test.ts:31`
exige `toolRegistry === toolEngine` e deve estar falhando.

## Arquivo(s) envolvido(s)

- `src/lib/ai/tools/registry.ts` (dono: Squad 70 / Agente 72)
- `src/lib/voice-runtime/ToolEngine.ts` (singleton `toolEngine`)
- `src/lib/ai/tools/executor.ts` (consome `toolEngine`)

## Alteração necessária

Em `registry.ts`, exportar/re-exportar o singleton `toolEngine` como `toolRegistry`
(em vez de `new ToolExecutionEngine()`), preservando a API pública (`registerTool`,
`executeTool`, `getAvailableTools`). Verificar também se ferramentas registradas em runtime
precisam de migração de estado (instâncias antigas descartáveis).

## Teste esperado

`npx vitest run src/lib/ai/tools/__tests__/aiToolRegistry.test.ts src/lib/ai/tools/__tests__/registry.test.ts`
— identidade `toolRegistry === toolEngine` verde; tool registrada via registry executável
via `toolEngine.executeTool`.

## Contexto adicional

- B-08 permanece bloqueador para uso real de function-calling (ONDA-014 §5): além do
  split-brain, zero tools de function-calling registradas em produção e gateway sem campo
  `tools` em `ProviderChatParams`. Este handoff cobre APENAS o split-brain.
- Trabalho deve ocorrer em worktree/branch `onda-034/<frente>` ou equivalente autorizado;
  sem merge/push sem deliberação do Agente 00.
- Referência: `32-ONDAS-DE-EXECUCAO/ONDA-014/RELATORIOS/ONDA-014-T02-tool-calling-B08.md`.

## Resolução
(Preenchido pelo destinatário.)
