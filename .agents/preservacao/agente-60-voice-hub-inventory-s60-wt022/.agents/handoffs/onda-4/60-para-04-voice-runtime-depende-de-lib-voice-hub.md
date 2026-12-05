# Handoff 60 → 04 (voice-runtime / ToolEngine — runtime canônico de voz)

**Data**: 2026-11-26 · **Origem**: Agente 60 — Aurora · **Ref**: `.agents/runs/pos3-60-voice-inventory.md`

## Contexto

`src/lib/voice-runtime/**` (canônico, seu domínio) importa diretamente de `src/lib/voice-hub/**` (legado gated). Acoplamento canônico→legado que bloqueia qualquer remoção futura do backend legado.

## Dependências exatas (verificadas em `1e1ecb76b`)

| Arquivo canônico | Import legado |
|---|---|
| `src/lib/voice-runtime/HttpToolExecutor.ts:1` | `isPrivateOrReservedHost` de `lib/voice-hub/validators/index.ts` |
| `src/lib/voice-runtime/providers/LLMGateway.ts:3-4` | `getAiConsent` de `lib/voice-hub/services/settingService.ts`; `createMetric` de `lib/voice-hub/services/metricService.ts` |
| `src/lib/voice-runtime/SessionManager.ts:8-9` | `webhookService` de `lib/voice-hub/services/webhook.service.ts`; `getAiConsent` de `settingService.ts` |

## Pedido

- Avaliar (com o dono de `lib/voice-hub`, Agente 60) a **extração dos 4 serviços** (`validators`, `settingService`, `metricService`, `webhook.service` + dependências `webhookEndpointService`, repositórios `settingRepository`, `metricRepository`, `tenantAiConsentRepository`, `webhookEndpointRepository`, `lib/env`) para `src/lib/voice-runtime/` ou `src/lib/shared/` — mudança de import apenas, baixo risco.
- Nota: não encontrei call-site de produção para `SessionManager`/`LLMGateway` fora de `src/lib/ai/tools/{executor,registry}.ts` (que usa só `ToolEngine`). Se o runtime de voz estiver dormente, a extração pode ser adiada — mas a decisão de "preservar legado" continua valendo até evidência contrária.

## Evidências

Grep `voice-hub` em `src/lib/voice-runtime/**` (4 arquivos, linhas citadas); relatório §1.1.1 e §5 item 5.
