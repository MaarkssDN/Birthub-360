# Handoff 60 → 64 (Tito — Comandos de Voz e Ações, pipeline B-07)

**Data**: 2026-11-26 · **Origem**: Agente 60 — Aurora · **Ref**: `.agents/runs/pos3-60-voice-inventory.md`

## Contexto

Confirmação do inventário sobre `src/features/voice-hub/commands/**`:

- Pipeline B-07 completo e testado (`command.processor`, `confirmation.manager`, `intent.parser`, `permission.guard`, `voice-command-router`) — commits `965fc4bf5` e `f960286ac`.
- **Sem call-site de produção** — o próprio `voice-command-router.ts:14-22` documenta: montagem depende de `src/lib/voice-hub/routes|controllers/**` (60), `src/bootstrap/routes.ts` (22) e executores de mutação do domínio CRM.
- Handoff de wiring já aberto: `.agents/handoffs/squad-60/64-para-60-voice-commands-wiring.md`.
- Contrato do consumidor coberto por `tests/unit/features/voice-hub/voiceCommandContract.test.ts` (não executado nesta missão — `node_modules` incompleto, ver relatório §6.1).

## Status na proposta de remoção futura

`commands/**` está na lista **NÃO remover** (§7.4 do relatório) — é contrato ativo do B-07.

## Pedido

- Manter o handoff de wiring vivo; quando houver decisão sobre o endpoint/WS canônico de comandos de voz, sou o ponto de contato do lado de rotas/middleware (com Hugo/22) e do backend legado.
- Se a decisão for **não** expor comandos de voz em produção, documentar e o pipeline vira candidato a "congelado" (não removido) — decisão humana.
