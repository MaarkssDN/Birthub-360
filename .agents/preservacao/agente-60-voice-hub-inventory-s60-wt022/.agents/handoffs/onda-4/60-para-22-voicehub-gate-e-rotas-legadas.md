# Handoff 60 → 22 (Hugo — Camada HTTP, Middlewares e Rotas)

**Data**: 2026-11-26 · **Origem**: Agente 60 — Aurora · **Ref**: `.agents/runs/pos3-60-voice-inventory.md`

## Contexto

Missão `POS3-60-VOICE-INVENTORY` (inventário, sem remoção — decisão vinculante de preservar legado).

## Achados que envolvem seu domínio (`src/bootstrap/routes.ts`, rotas)

1. `src/bootstrap/routes.ts:211` — `app.use('/api/voice-hub', authenticateToken, requireTenant, unavailableLegacyModule('voice-hub'))` → **503 `MODULE_NOT_READY` para 100% das rotas** do prefixo. Gate fail-closed intencional (P0 #693 item 6).
2. O router `src/lib/voice-hub/routes/index.ts` **não é importado por nenhum arquivo de produção** — mesmo sem o gate, as 19 sub-rotas legadas não estariam montadas. Só `src/lib/voice-hub/__tests__/tenant-isolation.test.ts` o referencia.
3. **Rotas nunca montadas** (comentários citam mount em `server.ts`, que não existe):
   - `src/lib/voice-hub/routes/telephony.routes.ts` (+ `controllers/telephony.controller.ts`, `services/telephonyService.ts`, `twilioClient.ts`) — webhooks Twilio por assinatura inalcançáveis.
   - `src/lib/voice-hub/features/prospecting/routes/birthhub360.routes.ts` — webhook server-to-server nunca montado.
4. Canonical já montado e ativo: `/api/integrations/birth-voice` (`routes.ts:206`), `/api/integrations/3cx` (`routes.ts:207`), `/api/cadence` (`routes.ts:259`).

## Pedido

- Se/quando for decidido o destino do módulo voice-hub, a **superfície HTTP legada é o primeiro candidato a remoção** — mas somente após o desacoplamento documentado no relatório §5/§7 (serviços ainda consumidos por `voice-runtime`, `settings` e `workers.ts`).
- Não alterar o gate sem decisão humana — ele é a proteção fail-closed vigente.

## Evidências

`src/bootstrap/routes.ts:206-213,285`; `src/bootstrap/legacyModuleGate.ts`; `src/lib/voice-hub/routes/index.ts:14-16` (comentário do birthhub360); `tests/unit/features/voice-hub-availability-gate.test.ts`.
