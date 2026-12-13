De: 96 (Nera), retomado pelo Claude a pedido do Marcelo em 11/12 depois do limite de sessão
Para: 22 (`src/shared/middlewares/requirePlatformOperator.ts`) · 98 (`src/config/env.ts`) · 20 (`src/bootstrap/workerServer.ts`, `src/bootstrap/healthchecks.ts`) · 90 (Hélio, infra/segredos)
Demanda: DEM-20261211-012 (b) e parte de (c)
Status: aberto
Prioridade: médio
Sprint destino: N/A

## Contexto
A DEM-20261211-012 pede (b) `PLATFORM_OPERATOR_TOKEN` com janela de rotação (dois tokens
aceitos) e log por uso sem registrar o token, e (c) alerta/health-check de SMTP ausente em
produção. Os arquivos que aplicam o token e o readiness não são do 96, então o 96 entregou só o
núcleo puro e testado, e o resto fica neste handoff. Nenhum arquivo de outro dono foi editado.

## O que já está na branch `agente/96-auth-hardening`
- `src/lib/auth/operator-token-rotation.ts`:
  - `matchOperatorToken(candidato, { current, previous })` devolve `'current' | 'previous' | null`.
    É fail-closed (sem `current`, nada é aceito) e a comparação é em tempo constante.
  - `logOperatorTokenUse(logger, { slot, route, ip })` registra o uso só com o slot, a rota e o
    IP, nunca o token. Uso do slot `previous` sai como `warn`.
  - Testes: `src/lib/auth/__tests__/operator-token-rotation.unit.test.ts`.
- `src/lib/auth/mailer-alert.ts`: em produção sem `SMTP_HOST`, o boot (`mountAuthHandler`) e cada
  pedido de reset/verificação saem como log `error` com o código `AUTH_MAILER_NOT_CONFIGURED`.

## Pedido por dono
- **98**: nova variável opcional `PLATFORM_OPERATOR_TOKEN_PREVIOUS` no schema, com o mesmo
  pré-processamento de string vazia e a mesma regra de força (mínimo de 32 caracteres) em produção.
  Ela só vale quando `PLATFORM_OPERATOR_TOKEN` também estiver definida. Documentar em `.env.example`.
- **22**: em `isValidPlatformOperatorToken`/`requirePlatformOperator`, trocar a comparação única por
  `matchOperatorToken(candidato, { current: env.PLATFORM_OPERATOR_TOKEN, previous: env.PLATFORM_OPERATOR_TOKEN_PREVIOUS })`
  e chamar `logOperatorTokenUse` a cada acesso aceito. Manter os testes negativos que já existem.
- **20**: o `/metrics` do worker (`workerServer.ts`) passa a usar a mesma função. No readiness
  (`healthchecks.ts`), incluir `dependencies.email = 'configured' | 'unconfigured'` (usar
  `isMailerConfigured` de `src/lib/auth/mailer-alert.ts`), como dependência NÃO crítica, igual a
  `storage`. Não deve derrubar o readiness.
- **90**: procedimento de rotação: (1) gerar o token novo; (2) mover o atual para
  `PLATFORM_OPERATOR_TOKEN_PREVIOUS` e pôr o novo em `PLATFORM_OPERATOR_TOKEN`; (3) migrar os
  clientes (scraper de métricas, operadores do BullBoard) acompanhando os `warn` com
  `slot: previous`; (4) remover `PLATFORM_OPERATOR_TOKEN_PREVIOUS`. Também ligar alerta de
  observabilidade no código de log `AUTH_MAILER_NOT_CONFIGURED`.

## Não verificado
- Se algum scraper de produção depende do token atual (não há acesso a produção daqui).
