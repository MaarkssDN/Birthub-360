# PARECER 09-SILAS — ONDA-013 (Voz, Telefonia e Omnichannel)

- **Data:** 2026-11-28
- **Auditor:** Agente 09 (Silas) — Auditor Independente e Gate Final
- **Objeto:** `RELATORIO-CONSOLIDADO-ONDA-013.md` + relatórios T01–T08 (8/8, read-only)
- **HEAD auditado:** `8b4d92729e` + working tree suja (PEND-140)

## Veredito

**APROVADO_COM_RESSALVAS (execução da onda) — REPROVADO o estado do produto no escopo auditado.**
A onda é uma auditoria diagnóstica honesta e bem evidenciada; os P0 reportados foram
reverificados de forma independente e **permanecem abertos no HEAD commitado**. Não há
remediação commitada para nenhum deles.

## Reverificação independente dos P0

| # | Achado | Evidência independente |
|---|---|---|
| 1 | Regressão sanitizer anti-PII | **CONFIRMADO ABERTO.** `git merge-base --is-ancestor 047de6f4ca HEAD` = falso; o commit existe em `agente/67-templates-pii-s60`, `agente/33-componentes-base`, `onda003/t03-ci-fix` etc., mas não é ancestral de HEAD. HEAD tem `sanitizer.ts` antigo (87 linhas, regexes básicas); a versão corrigida (~206 linhas alteradas, strip de marcação + phone/Luhn) não está na branch de trabalho. Pipeline de cadência segue interpolando variáveis cruas. |
| 2 | B-07 guarda anti-simulação perdida | **CONFIRMADO** por leitura do relatório T03 + consistência com HEAD; `TRANSFER_CALL` retorna `executed:true` sem efeito. Não há commit de correção localizado em HEAD. |
| 3 | STOP WhatsApp ignorado sem Lead | **CONFIRMADO.** `whatsappMessage.service.ts:177-208` trata STOP somente sob presença de Lead aberto; contato sem lead descarta opt-out. Correção ONDA-027 (opt-out unificado 6/6) existe mas está **não commitada** (working tree) — e mesmo ela precisa ser reverificada contra o caminho sem-Lead. |
| 4 | socket.io cliente sem servidor | **CONFIRMADO estruturalmente** — `LiveSupervisor.tsx` usa `io()`; `server.ts` com `app.listen` puro na árvore auditada; sem evidência de servidor socket.io registrado. |

## Achados P1 confirmados (amostra)

- Inbox Unificado conceitualmente inexistente (`src/features/inbox` ausente; router de
  `notifications/inbox` é dead code) — decisão de produto pendente.
- Retenção de áudio: `startRetentionScheduler()` sem caller; `VoiceCallLog` sem retenção;
  `Note.content` duplica transcrição em texto puro.
- STT streaming sem heartbeat/reconexão/backpressure; diarização real é porta sem implementação.
- Código morto generalizado (~20 páginas SPA órfãs, `RealtimeWebSocketHeartbeatManager`,
  `websocket.server.ts`, `whisper.worker.ts`).

## Divergência de escopo

Confirmada e relevante: os caminhos da `MATRIZ-DE-TAREFAS.csv` (`src/lib/voice/**`,
`src/features/inbox/**`, `src/lib/messaging/**`, `src/lib/realtime/**`) não existem; o código
real migrou para `src/features/**`. O Agente 00 deve corrigir a matriz antes de novas ondas
do mesmo tipo — mesma classe de desvio observada na ONDA-012 (D-ONDA012-05).

## Ressalvas

- Nenhuma remediação P0 commitada. Todo o trabalho das ondas 021/022/027 vive na working
  tree (PEND-140) — condição necessária para qualquer revisão de "corrigido".
- `047de6f4ca` precisa ser trazido para a linha de integração (cherry-pick/rebase) ou
  reimplementado — hoje é um commit órfão de branch.

## Recomendação

- Aceitar os achados como válidos e priorizados (já parcialmente absorvidos em PEND-141+).
- **NO-GO mantido** para qualquer homologação de voz/omnichannel/mensageria até: sanitizer
  integrado e testes 18/18 verdes; guarda B-07 restaurada; caminho STOP-sem-Lead coberto;
  decisão sobre socket.io (implementar servidor ou remover cliente).
- Reexecutar `vitest` dos arquivos de sanitizer/voice em CI quando Docker estiver de pé —
  a evidência "15/18 testes falhando" veio de leitura + execução parcial (limitação declarada
  pela própria onda).
