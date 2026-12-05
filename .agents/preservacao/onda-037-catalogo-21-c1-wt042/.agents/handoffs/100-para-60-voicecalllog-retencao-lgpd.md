- De: 00-Astra (coordenação, achado da auditoria de schedulers voice-hub)
- Para: 60-Aurora / 62-Sol / 15-Olavo (Squad 60 voz + Squad 10 retenção)
- Onda: ONDA-034 (desdobramento)
- Status: aberto
- Prioridade: alto (risco LGPD ativo)

## Problema

Auditoria de `retentionScheduler`/`slaScheduler` (ae395c348e) revelou que o risco LGPD
real de voz **não está em `CallLog`** (somente escrita pelo módulo gated/EM BREVE), mas
em **`VoiceCallLog`**, gravada ativamente por webhooks de produção
(`birthVoice.webhook.ts:~127`, `voiceResult.webhook.ts:~276`). **Não existe nenhum
purge/retenção para `voiceCallLog` no codebase** — dados de voz acumulam sem expurgo.

Adicional: `CallLog` não possui índice em `timestamp` — o `deleteMany` do
`purgeExpiredCallLogs` faria seq scan (schema é do Agente 11 — avaliar junto).

## Arquivo(s) envolvido(s)

- `prisma/schema.prisma` — model `VoiceCallLog` (localizar; provável ausência de índice temporal)
- `src/lib/voice-hub/**` ou serviço de webhook que grava `VoiceCallLog`
- `src/lib/voice-hub/services/retentionScheduler.ts` (padrão a estender)

## Alteração necessária

1. Definir política de retenção para `VoiceCallLog` (prazo a deliberar — sugerir alinhar
   ao `CALL_LOG_RETENTION_DAYS` ~365d ou menor dado sensível de voz).
2. Estender/criar scheduler de purge análogo ao `retentionScheduler` existente, com
   idempotência, métrica e shutdown simétrico.
3. Adicionar índice em campo temporal de `CallLog`/`VoiceCallLog` se ausente (handoff
   cruzado com 11-Pietro se envolver migration).
4. Validar consentimento/opt-out antes do purge (07-Íris) — purge é por tempo, mas
   confirmar que não há obrigação de retenção maior por gravação.

## Teste esperado

Teste de integração: registros `VoiceCallLog` fora da retenção são expurgados; dentro
da retenção preservados; execução idempotente; isolamento por tenant se aplicável.

## Contexto adicional

- Relatório completo: `D:/PRESERVACAO/BIRTHUB360_OPERACAO_GLOBAL_CONSOLIDACAO_E_EXECUCAO/AUDITORIAS-20261129/RELATORIO-SCHEDULERS-VOICEHUB-LGPD-ae395c348e.md`
- Proposta de patch dos schedulers existentes: `PROPOSTA-SCHEDULERS.patch.md` (mesmo diretório).
- Módulo Voz & Telefonia permanece EM BREVE até homologação — schedulers operam
  independente das rotas gated.

## Resolução
(Preenchido pelo destinatário.)
