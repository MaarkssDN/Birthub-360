# Handoff 60 → 00 (Astra — Coordenador Global)

**Data**: 2026-11-26 · **Origem**: Agente 60 — Aurora · **Ref**: `.agents/runs/pos3-60-voice-inventory.md`

## Contexto

Missão `POS3-60-VOICE-INVENTORY` concluída: inventário + proposta entregues em `.agents/runs/pos3-60-voice-inventory.md`. **Nada foi removido** — preservação temporária mantida conforme decisão vinculante.

## Síntese para deliberação

1. **Backend legado `src/lib/voice-hub/**`**: HTTP 100% selado (gate 503 + routers nunca montados), MAS ~10 módulos de serviço/repositório seguem consumidos por código canônico (`voice-runtime`, `settings`, `organization-modules`, `workers.ts`). Não é removível sem desacoplamento prévio.
2. **Frontend `src/features/voice-hub/**`**: só `VoiceHubView` (rota oculta mas viva, já em API canônica) e `LandingInnovative` (`/landing-new`) são alcançáveis. ~100 arquivos (pages/Dashboard, Studio, store, services, voip, transcription) são UI morta — preservados, candidatos naturais à primeira etapa de remoção futura.
3. **Fila `'webhooks'`**: worker ativo no boot, produtor único é serviço legado — provavelmente ociosa; handoff aberto para Pina/Ivo.
4. **B-07 commands**: contrato vivo sem call-site; handoff 64→60 já existia, reafirmado.

## Pedidos ao orquestrador

1. **Ambiente**: `node_modules` do worktree (junction → `C:\Github\Birthub-360\node_modules`) está incompleto (sem `package.json`/`dist` em vite/vitest/typescript, sem `.bin`). Nenhum teste pôde ser executado. Necessário reinstall no checkout principal antes de gates futuros.
2. **Decisão pendente**: a proposta de remoção controlada (§7 do relatório) exige decisão humana específica por etapa — não está coberta pela ordem de preservação. Sugiro agendar deliberação após o desacoplamento dos itens §5 (5-7).
3. **Dono de `src/lib/voice-hub/**`**: a matriz rev. 2026-11-24 me designa (60) como dono do backend legado "até deliberação de decommission" — confirmo e permaneço como ponto focal.

## Handoffs emitidos (todos em `.agents/handoffs/onda-4/`)

`60-para-22`, `60-para-23-16`, `60-para-04`, `60-para-65`, `60-para-61`, `60-para-64`, `60-para-00` (este).
