# HANDOFF 00 (Astra) → ORQUESTRADOR HUMANO — Deliberações pendentes da triagem de handoffs

- **De:** 00 — Astra (Coordenador Global)
- **Para:** Orquestrador Humano
- **Data:** 2026-12-04
- **Origem:** triagem completa dos 64 handoffs com `Status: aberto` em `.agents/handoffs/` (5 lotes de auditoria somente-leitura)
- **Status:** aberto
- **Prioridade:** alto (destrava ~10 itens executáveis + 6 bloqueados)

## Contexto

Dos 64 handoffs abertos: 15 já RESOLVIDOS (status desatualizado nos arquivos), 32 despachados para execução em 6 pacotes (EP1–EP6, worktrees `handoff-*`), 1 obsoleto, e os itens abaixo aguardam deliberação. Nada aqui foi decidido por agente — todos exigem "ok" humano ou decisão do 00 com ratificação.

---

## D-H1 · Ownership: paths ausentes da MATRIZ_PROPRIEDADE.md (3 handoffs convergentes)

**Handoffs:** `onda-3/41-para-00-integracao-notas-activities.md`, `onda-3/43-para-00-prospecting-ownership-divergencia.md`, `squad-40/40-para-00-ownership-gaps-e-escalonamentos.md`, `squad-80/00-para-00-matriz-features-mobile.md`

**Problema:** `src/features/calendar/**`, `src/features/activities/**`, `src/features/prospecting/**`, `src/features/integrations/**`, `src/features/crm/components/**`, `hubTasks.*`, `crm360/**`, `src/features/mobile/**` não constam na `.agents/MATRIZ_PROPRIEDADE.md`; AGENTS.md locais têm IDs legados ("Agente 05/12"). Isso bloqueia o roteamento de ~6 correções já despachadas (EP4/EP5/EP6 trabalharam sem dono formal).

**Proposta do 00 (aguarda ratificação):**
- `prospecting/**` (outbound+scoring) → **43 — Amon**
- `calendar/**` + `activities/**` → **45 — Otto**
- `integrations/**` → **50 — Atlas** (coordenador do squad)
- `crm/components`, `crm360`, `hubTasks` → **41 — Cadu**
- `features/mobile/**` → rateio conforme proposta do próprio 80 (Squad 80, agentes 80–89 por subdomínio)
- Corrigir AGENTS.md locais com IDs do roster vigente

**Decisão necessária:** ratificar o rateio proposto ou ajustar; depois o 00 publica na matriz.

## D-H2 · SessionService morta (`src/lib/auth/session.service.ts`)

**Handoffs:** `onda-3/96-para-00-session-service-morta.md`, `100-para-96-session-service-e-password-hash.md` (item 1)

**Problema:** serviço existe, sem nenhum consumidor de produção (só teste unitário). B-03 já coberto pelo Better Auth DB.

**Alternativas:** (a) remover serviço + teste; (b) integrar de fato; (c) manter marcado como morto. **Recomendação:** (a).

## D-H3 · Máquina de estados do pipeline Kanban

**Handoff:** `onda-3/42-para-04-kanban-transicoes-sem-maquina-de-estados.md` → escalado ao 00

**Problema:** `CrmBoard.tsx` faz `PUT /api/leads/:id {status}` direto; `LeadUseCases.updateLeadStatus` só tem gate de ganho — sem validação de transições inválidas nem motivo obrigatório em perda.

**Decisão necessária (produto):** transições válidas, estágios terminais won/lost, motivo de perda obrigatório, campos de fechamento. Sem isso, nenhum executor implementa.

## D-H4 · API versioning (`/api/v1`, headers Deprecation/Sunset)

**Handoff:** `onda-6-20261114/18-para-00-api-versioning-headers-e-v1.md`

**Problema:** política escrita (ADR-011 + `docs/api/API_VERSIONING_POLICY.md`), mas ratificação + middleware de headers + decisão sobre `/api/v1` pendentes.

**Decisão necessária:** ratificar política e autorizar montagem do middleware; decidir se `/api/v1` entra agora ou fica adiado.

## D-H5 · MEL-41/47/48: filas governadas + socket.io + ADR-011

**Handoff:** `onda-6/16-para-00-mel41-47-48-decisoes.md`

**Problema:** `socket.io`/`socket.io-client` ainda em package.json; 13 filas de domínio sem `GOVERNED_QUEUE_JOB_OPTIONS` (`src/lib/queue/jobPolicy.ts` existe); aceite do ADR-011 pendente.

**Decisão necessária:** rotear adoção de `defaultJobOptions` aos donos das filas; aceitar ADR-011; definir ordem de remoção do socket.io (depende da migração SSE do LiveSupervisor — EP3 em execução).

## D-H6 · PEND-171: divergência P0-03 (`googleEventId` null vs fallback)

**Handoff:** `59-para-44-pend171-tsc-prismacalendarschedulerport.md` — erro TSC já corrigido na branch saneada (`a3c425a5a5`, parecer 09 APROVADO_COM_RESSALVAS), MAS:

- Na branch: `googleEventId: string | null` (correção P0-03 — sem ID fabricado)
- Na main: ainda `fallback-event-${randomUUID()}` (comportamento antigo que fabrica ID)

**Decisão necessária (achado B1 do parecer):** prevalece P0-03 (`null` honesto) ou o fallback da ONDA-022? Merge/publicação depende de DEL-09. **Recomendação:** P0-03 — fabricar ID de evento Google é dado falso (B-06/§25).

## D-H7 · Legendas de mídia em voice-hub (`useMediaCaption`)

**Handoff:** `onda-3/34-para-60-voicehub-a11y-debt.md` (parcial — EP5 executou só itens estruturais)

**Problema:** `<audio>`/`<video>` em Telephony.tsx:128, Organization.tsx:451 sem track. Backlog WF6 pede decisão: legenda real vs. isenção instrumental (áudio de chamada telefônica).

**Decisão necessária:** política de legenda para mídia de voz — bloqueia ~4 diagnósticos do backlog.

## D-H8 · Gaps de cobertura de produto (AC-MKT-002/003, SLA mesa de tratamento)

**Handoff:** `08-para-00-cobertura-modulos-gaps-produto.md`

**Problema:** gaps de produto escalados ao humano em 19/11; schema segue sem model de créditos/ledger; mesa-tratamento sem SLA.

**Decisão necessária:** (a) abrir handoffs de implementação ou (b) registrar revogação formal dos ACs para o 08 encerrar.

## D-H9 · SwarmAuditLog — schema ausente, endpoint 500 (CRÍTICO funcional)

**Handoffs:** `100-para-11-swarmauditlog-schema.md`, `onda-1/14-para-01-swarm-audit-log-schema.md`, `onda-1/14-para-07-swarm-audit-service-e-404-agentes.md`

**Problema:** `GET /api/agent/characters/activity` retorna 500 — `swarmAudit.service.ts` faz cast para `prisma.swarmAuditLog` que não existe no schema. PR #487 aprovado tecnicamente mas merge condicionado a decisão de retenção LGPD (quanto tempo guardar audit log de IA).

**Decisão necessária:** (1) prazo de retenção do SwarmAuditLog (base legal + expurgo — envolve 07 Íris e 15 Olavo); (2) merge via janela DEL-09; (3) após schema, executar os 2 handoffs de 404s de rotas (rota `pending-actions`, trace 200-vazio, erro de auditoria explícito).

## D-H10 · Retenção LGPD VoiceHub (schedulers + VoiceCallLog)

**Handoffs:** `100-para-60-schedulers-retencao-lgpd-voicehub.md`, `100-para-60-voicecalllog-retencao-lgpd.md`

**Problema:** `startRetentionScheduler`/`startSlaScheduler` existem sem callers; `VoiceCallLog` sem purge. Depende de prazo de retenção (mesma família de D-H9).

**Decisão necessária:** política de retenção de voz/gravação → depois 60/15 implementam.

## D-H11 · AGENTS.md §15 paths reservados inexistentes

**Handoff:** `onda-ownership-100-agentes/03-para-00-agents-md-paths-reservados-inexistentes.md`

**Problema:** `src/lib/db/rls`, `src/workers`, `tailwind.config.js` reservados mas inexistentes; `allowMissingPath` no manifesto.

**Decisão necessária:** ajustar §15/MATRIZ para paths reais ou criar os diretórios; depois remover exceções do manifesto.

## Itens bloqueados já cobertos por DEL existentes (sem novo DEL necessário)

- `100-para-59-drift-monitor-bitrix` → aguarda DEL-09 (merge da branch `onda-036/saneado-pend171-drift-monitor` já APROVADA_COM_RESSALVAS)
- `11-para-15-env-identidade-visual` (verificação) → Safira pode verificar sem deliberação; **rotação** → DEL-07
- `100-para-78-finops` budget → DEL-13 (cotas/FinOps); EP4 executa só o `logAiUsage`

## Resumo para deliberação em lote

| # | Item | Tipo | Recomendação do 00 |
|---|------|------|--------------------|
| D-H1 | Ownership gaps (5 paths) | governança | ratificar rateio proposto |
| D-H2 | SessionService morta | código | remover (a) |
| D-H3 | State machine kanban | produto | definir transições + motivo perda |
| D-H4 | API versioning | arquitetura | ratificar + middleware; /v1 adiado |
| D-H5 | Filas governadas + socket.io | arquitetura | aceitar ADR-011; socket.io sai após EP3 |
| D-H6 | PEND-171 null vs fallback | correção | prevalece P0-03 (null) |
| D-H7 | Legendas voice-hub | a11y/produto | isenção instrumental p/ áudio de chamada |
| D-H8 | Gaps AC-MKT/SLA | produto | decidir escopo ou revogar ACs |
| D-H9 | SwarmAuditLog schema | schema+LGPD | criar model + retenção definida |
| D-H10 | Retenção VoiceHub | LGPD | definir prazo → 60/15 implementam |
| D-H11 | Paths reservados §15 | governança | ajustar para paths reais |

**Desbloqueio:** cada "ok" converte o item correspondente em handoff executável para a próxima onda.
