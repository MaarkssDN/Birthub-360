- De: 100-Catarina (sessão secundária ONDA-034)
- Para: 59-Ruy (Observabilidade e Reconciliação de Sync — Squad 50)
- Onda: ONDA-034
- Status: aberto
- Prioridade: normal

## Problema

`detectBitrixLocalDrift` — implementação completa de detecção de drift local×Bitrix —
não tem nenhum chamador de produção (ONDA-024 S-01; reverificado 2026-11-29: somente
`src/features/integrations/bitrix/service/__tests__/driftMonitor.test.ts` referencia).
Sem scheduler/rota/worker, não existe reconciliação nem alerta de drift — mitigação B-11/B-12
parcialmente morta (ONDA-012 T08).

## Arquivo(s) envolvido(s)

- `src/features/integrations/bitrix/service/driftMonitor.ts` (dono efetivo: `src/features/integrations/bitrix/**` — Squad 50)
- Local de agendamento: `src/lib/queue/bitrixSync.worker.ts` ou scheduler de reconciliação existente

## Alteração necessária

Conectar `detectBitrixLocalDrift` a um job periódico (sugestão: tick do `bitrixSync` ou nova
fila `bitrix-drift-scan` com `GOVERNED_QUEUE_JOB_OPTIONS`) que persista/publica o relatório
de drift; ou expor rota admin autenticada. Não criar camada nova se já existir ponto de
reconciliação — verificar `bitrixEventMeshBridge`/syncRules antes.

## Teste esperado

Teste de integração: enfileirar/executar scan → drift detectado gera registro/alerta;
organização sem divergência → relatório limpo.

## Contexto adicional

- Relatórios: `32-ONDAS-DE-EXECUCAO/ONDA-012/RELATORIO-T08-ruy-reconciliacao.md`,
  `32-ONDAS-DE-EXECUCAO/ONDA-024/MAPA-COMPONENTES-ORFAOS.md` (S-01).
- Classe no inventário ONDA-034: INTEGRAR.

## Resolução
(Preenchido pelo destinatário.)
