# Handoff — 96 (Nera) → 00 (Astra): SessionService in-memory está morto em produção — proposta de remoção

```
De: 96 — Nera (Autenticação, Sessões e OAuth)
Para: 00 — Coordenador
Onda: 4 (missão POS3-96-SESSIONS-COOKIES)
Status: aberto — aguardando decisão (deleção NÃO executada unilateralmente)
Prioridade: baixa (higiene/risco de uso indevido futuro)
```

## Problema

`src/lib/auth/session.service.ts` implementa rotação de refresh token (RTR) + fingerprint de
cliente (bloqueador B-03) **inteiramente em memória** (`Map` por processo). O cabeçalho do
próprio arquivo (linhas 9-13) já alerta que ele não está conectado a nenhuma rota de produção —
a sessão real é o Better Auth (tabela `Session`, Postgres).

O risco não é o código morto em si, é **alguém importá-lo no futuro** achando que é o store de
sessão: em multi-instância, rotação em uma instância é invisível para as demais, e um restart
esvazia todas as famílias de token — falha silenciosa de segurança.

## Evidência de ausência de consumidores (grep exaustivo, repo inteiro menos node_modules)

Imports de `src/lib/auth/session.service.ts` — SOMENTE estes dois arquivos de teste:

- `src/lib/auth/__tests__/session.service.unit.test.ts`
- `tests/unit/lib/auth/sessionService.test.ts`

Demais matches de `sessionService`/`SessionService` no repo são classes homônimas de outros
domínios, confirmadas por leitura:

- `src/features/roleplay/services/roleplaySession.service.ts` e
  `src/features/intelligence/services/roleplay-session.service.ts` — sessões de roleplay (não-auth).
- `src/lib/voice-hub/services/sessionService.ts` (+ `repositories/sessionRepository.ts`) —
  sessões de atendimento do voice-hub (tabela própria, não tokens de auth).

Nenhuma rota, middleware, worker ou `server.ts` referencia o módulo.

## Proposta (decisão do 00)

Opção A (recomendada): **remover** `src/lib/auth/session.service.ts` e os dois arquivos de
teste que só existem para ele. A capacidade B-03 (rotação de refresh token com detecção de
reuso) já é coberta pelo Better Auth (sessões em banco, `revokeSessionsOnPasswordReset`,
revogação por `/api/auth-extra/sessions/*`). Se um dia for necessário RTR próprio, deve nascer
persistido (Redis/DB), não in-memory.

Opção B (conservadora): manter o arquivo mas adicionar `@deprecated` + `throw` em
`createSession`/`rotateRefreshToken` fora de `NODE_ENV=test` — quebra ruidosa em vez de
falha silenciosa se alguém tentar usar em produção.

## Arquivos envolvidos

- `src/lib/auth/session.service.ts` (242 linhas)
- `src/lib/auth/__tests__/session.service.unit.test.ts`
- `tests/unit/lib/auth/sessionService.test.ts`

Relatório completo: `.agents/runs/pos3-96-sessions.md`.
