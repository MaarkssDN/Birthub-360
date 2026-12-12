De: 77 (Gaia), trabalho concluído pelo Claude (Claude Duet) por pedido do Marcelo em 11/12
Para: 43 (Amon, dono de src/features/prospecting/** e src/config/prospecting-integrations.ts) · 07 (Íris, base legal LGPD) · 40 (Ravi, fluxo)
Onda: consolidacao-567 (DEM-20261211-003)
Status: em-andamento
Prioridade: alto
Bloqueador-ref: B-13
Sprint destino: N/A

## Problema
As chamadas de IA do outbound legado (`src/features/prospecting/outbound/server/ai.ts`) enviavam
nome, e-mail e cargo do decisor (e texto livre de chat) a Groq/Gemini sem o gate de consentimento
LGPD que o enxame usa (`hasPiiExternalConsent`, `src/shared/services/aiPiiConsent.service.ts`).
O outbound legado não tem `organizationId`: o tenant é a `company` da sessão (`auth.ts`).

## Decisão do Marcelo (11/12)
Mapear `company` → `organizationId` canônico, em vez de manter o outbound bloqueado até o #709.

## Arquivos envolvidos (edição mínima)
- `src/features/prospecting/outbound/server/ai.ts` — `generateCopiesWithEngine` (Groq, Gemini),
  `enrichLeadWithPublicNewsAndScripts` (Gemini, Groq), `chatWithLLaMA3` (Groq, Gemini): novo
  parâmetro final `tenantCompany` + `resolveExternalConsent`; sem consentimento, só o motor local.
- `src/config/prospecting-integrations.ts` — `getOutboundCompanyOrganizationId`: lê o mapa explícito
  `OUTBOUND_COMPANY_ORGANIZATION_MAP` (`company=organizationId`, separado por vírgula). Sem entrada,
  devolve `null` (fail-closed). Não aceita curinga.
- `routes/leads.routes.ts` (2 chamadas) e `routes/chat.routes.ts` (1 chamada): passam `company`.
- `.env.example`: documenta `OUTBOUND_COMPANY_ORGANIZATION_MAP`.
- Testes: `tests/unit/features/prospecting/outbound/aiConsent.test.ts` (novo),
  `tests/unit/config/prospecting-integrations.test.ts` (resolver) e ajuste de 1 teste em
  `ollamaEndpoint.test.ts` (Groq agora exige mapa + consentimento da organização).

## Como liberar Groq/Gemini para uma empresa
1. `OUTBOUND_COMPANY_ORGANIZATION_MAP=birthhub360=<id da Organization>` (a company já normalizada).
2. Esse mesmo `<id>` em `AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS` (ou `*`), como no resto da plataforma.
A company crua na lista de consentimento não libera nada.

## Pendências
- 07: confirmar a base legal antes de colocar qualquer organização na lista de consentimento.
- Ollama (motor local autorizado pelo servidor) não passa pelo gate; se `OLLAMA_BASE_URL` apontar
  para host de terceiros, a base legal desse envio é decisão da 07.
- Fora do gate por não carregarem dado de titular: `turboSearch.interpretTurboSearch` (já aplica
  `redactPII` + consentimento explícito + org), `lookalike-scoring` (texto firmográfico de PJ) e
  `AIProviderRouter.parseNaturalLanguageQuery` (sem chamador no código).
- O mount `/api/outbound` em `src/bootstrap/routes.ts` continua fechado (503) na main; este gate vale
  quando ele for reaberto. O #709 (remoção do outbound) segue como proposta separada.

## Teste esperado
`npx vitest run --config vitest.unit.config.ts tests/unit/features/prospecting tests/unit/config/prospecting-integrations.test.ts` verde.
