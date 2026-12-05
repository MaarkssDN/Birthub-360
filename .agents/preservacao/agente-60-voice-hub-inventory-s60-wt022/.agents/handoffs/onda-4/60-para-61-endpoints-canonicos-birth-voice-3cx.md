# Handoff 60 → 61 (Bela/Lino — birth-voice e threecx, integrações de voz canônicas)

**Data**: 2026-11-26 · **Origem**: Agente 60 — Aurora · **Ref**: `.agents/runs/pos3-60-voice-inventory.md`

## Contexto

Inventário voice-hub confirmou que **seu domínio já é o substituto canônico completo** do backend legado.

## Cobertura canônica verificada

| Legado gated/morto | Canônico ativo | Evidência |
|---|---|---|
| `/api/voice-hub/call-logs`, outbound, suppressions | `/api/integrations/birth-voice/*` (`routes.ts:206` → `birthVoiceRoutes`) | `voiceHub.api.ts:92-198` já consome |
| `telephony.routes.ts` (Twilio, nunca montado) | `/api/integrations/3cx` (`routes.ts:207` → `threecxRoutes`) | `voiceHub.api.ts:145-152` |
| Cadências com toque de voz | `/api/cadence/runs` (`routes.ts:259`) | `voiceHub.api.ts:188-198` |

## Candidatos a remoção futura no SEU escopo de referência (lib/voice-hub, dono 60 — só registro)

- `src/lib/voice-hub/routes/telephony.routes.ts`, `controllers/telephony.controller.ts` (+ `.dialStatus/.transfer/.voiceOverride` tests), `services/telephonyService.ts`, `services/telephonyProvider.ts`, `services/twilioClient.ts`, `services/outboundCallService.ts` — todos atrás do gate ou nunca montados; funcionalidade já coberta por threecx/birth-voice.
- `src/lib/voice-hub/features/prospecting/**` — rotas birthhub360 nunca montadas.
- `src/lib/voice-hub/repositories/birthhub360CallResultRepository.ts` — idem.

## Pedido

- Se houver divergência de contrato entre o que `VoiceHubView` espera (`voiceHub.api.ts`) e o que birth-voice/3cx entregam, abrir correção — o frontend já foi migrado e trata erro honestamente (allSettled + banner).
- Nenhuma ação de código necessária agora; este handoff é de **confirmação de cobertura** para a proposta de remoção futura (§7 do relatório).
