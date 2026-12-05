- De: 100-Catarina (sessão secundária ONDA-034)
- Para: 96-Nera (Autenticação, Sessões e OAuth — `src/lib/auth/**`)
- Onda: ONDA-034
- Status: aberto
- Prioridade: alto

## Problema

1. **Decisão pendente (humana/Squad 90)**: `src/lib/auth/session.service.ts` implementa
   Refresh Token Rotation + reuse detection + fingerprint (cabeçalho cita B-03), mas
   **nenhum import fora de testes** — reverificado 2026-11-29 (somente
   `session.service.unit.test.ts` e `tests/unit/lib/auth/sessionService.test.ts`).
   O runtime autentica por sessão opaca Better Auth (cookie HttpOnly, linha `Session`),
   que já mitiga B-03 por revogabilidade. Decisão necessária: integrar (endpoint de
   refresh dedicado) ou remover o código morto e registrar a mitigação Better Auth.
   **Auth não muda sem aprovação humana** — este handoff é para formalizar a decisão e
   corrigir os testes.

2. **Correção P2 confirmada pendente**: `src/lib/auth/password-hash.ts:91-110` —
   `verifyPasswordHash` propaga exceção do Argon2id (`"maxmem" limit was hit`) em vez de
   retornar `false` quando o hash PHC tem parâmetros absurdos; o `try/catch` só cobre o
   fallback scrypt. Teste `password-hash.unit.test.ts` correspondente falha.
   Correção candidata: try/catch no branch Argon2 + tetos máximos de `m/t/p`.

3. **Testes dessincronizados**: `session.service.unit.test.ts` falha em `sweepExpired`
   (método inexistente), `createSession` sem validação de inputs — 3 falhas + 1 de
   password-hash = 4 testes vermelhos na suíte `src/lib/auth/__tests__` (ONDA-016 T06).

## Arquivo(s) envolvido(s)

- `src/lib/auth/session.service.ts`
- `src/lib/auth/password-hash.ts`
- `src/lib/auth/__tests__/{session.service,password-hash}.unit.test.ts`

## Alteração necessária

- password-hash: correção cirúrgica do branch Argon2 (try/catch + limites máximos).
- session.service: após decisão humana, ou integrar ou remover; alinhar testes à
  implementação vigente (criar `sweepExpired` ou remover os testes correspondentes —
  nunca enfraquecer assert para "ficar verde").

## Teste esperado

`npx vitest run -c vitest.unit.config.ts src/lib/auth/__tests__ tests/unit/lib/auth`
— 32/32 verde (ou suíte ajustada à decisão sobre SessionService).

## Contexto adicional

- Relatório: `32-ONDAS-DE-EXECUCAO/ONDA-016/RELATORIO-ONDA016-T06.md` (matriz 14 verificações;
  B-03 PARCIAL — não marcar como revalidado integralmente).
- Classe no inventário ONDA-034: DEPENDENTE_DE_DECISAO_HUMANA (item 1) + CORRIGIR (itens 2-3).

## Resolução
(Preenchido pelo destinatário.)
