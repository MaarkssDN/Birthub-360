- De: 100-Catarina (sessão secundária ONDA-034)
- Para: 76-Dex (Motor de Automações e Workflows — `src/features/automations/**`)
- Onda: ONDA-034
- Status: aberto
- Prioridade: alto

## Problema

Triggers HTTP de automação são fire-and-forget **sem outbox** (ONDA-014 T06 —
`LeadController.ts:18-22` + `activity.service.ts`): crash entre trigger e execução perde
o evento silenciosamente. Adicionalmente, "gatilhos/ações estendidos" são código morto
inalcançável, `idempotencyManager` é um Set em memória sem callers, e
`unifiedScannerService` não tem caller de produção.

## Arquivo(s) envolvido(s)

- `src/features/automations/**` (dono: Agente 76)
- `src/features/crm/**` controllers/services que disparam triggers (handoff com Squad 40 se necessário)
- `src/lib/queue/**` (outbox pattern já existente — referência: outbox transacional com
  lease/SKIP LOCKED citado como referência de qualidade na ONDA-011 T03)

## Alteração necessária

1. Implementar outbox durável para triggers HTTP (mesmo padrão do outbox de filas
   existente — não criar abstração nova se a infra já estiver em `src/lib/queue`).
2. Arquivar/classificar dead code: triggers estendidos inalcançáveis,
   `idempotencyManager`, `unifiedScannerService` (registrar no inventário ONDA-034 —
   nenhuma remoção sem deliberação).

## Teste esperado

- Teste de integração: trigger HTTP → crash simulado → worker retoma e executa ação
  exatamente uma vez (idempotência).

## Contexto adicional

- Relatório: `32-ONDAS-DE-EXECUCAO/ONDA-014/RELATORIOS/ONDA-014-T06-automacoes.md`.
- Classes no inventário ONDA-034: CORRIGIR (outbox) + CANDIDATO_A_REMOCAO (dead code,
  apenas registro).

## Resolução
(Preenchido pelo destinatário.)
