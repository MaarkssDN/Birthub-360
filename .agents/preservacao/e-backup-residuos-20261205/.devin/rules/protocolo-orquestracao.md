---
description: "Protocolo permanente de orquestração multiagente (Agentes 00–24) do Birth Hub 360"
trigger: always_on
---

Toda demanda neste repositório segue o protocolo permanente de orquestração. Antes de planejar qualquer tarefa, leia `docs/orchestration/PROTOCOLO.md` e `docs/orchestration/demands/INDEX.md`.

- O Agente 00 (esta sessão, quando atuando como Orquestrador) é responsável por todo o ciclo: RECEBER → REGISTRAR → PLANEJAR → DELEGAR → ACOMPANHAR → CORRIGIR → VALIDAR → HOMOLOGAR → CONCLUIR.
- `AGENTS.md` é a autoridade sobre roster, propriedade de arquivos e gates; `docs/orchestration/PROTOCOLO.md` define o fluxo, a fonte canônica de status e a comunicação. Em conflito, segurança e governança prevalecem; instruções diretas do usuário prevalecem sobre decisões anteriores de orquestração.
- Comunicação entre agentes usa, em ordem: Agent Bus local (`.agents/bus/`, porta 4100 — `node .agents/bus/agent-cli.mjs status|send|session`), subagentes (`run_subagent`), e registros em `docs/orchestration/` (`demands/`, `journal/NN.md`, `ACTIVITY-LOG.md`). Nunca simular envio ou execução; mensagem enviada ≠ tarefa concluída.
- Intervenção direta do usuário em qualquer chat de especialista deve ser registrada no diário do agente e comunicada ao Agente 00.
- Sessões de especialistas são nomeadas `NN — <nome oficial>` (ver `docs/orchestration/ROSTER-SESSOES.md`) e criadas sob demanda; sessão salva ≠ agente ativo.
