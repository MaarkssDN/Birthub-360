# PARECER 09-SILAS — ONDA-012 (Integrações Externas)

- **Data:** 2026-11-28
- **Auditor:** Agente 09 (Silas) — Auditor Independente e Gate Final
- **Objeto:** `RELATORIO-CONSOLIDADO-ONDA-012.md` + relatórios T01–T08 (8/8 CONCLUÍDA, read-only)
- **HEAD auditado pela onda:** `8b4d92729e` (branch `feat/squad-100-criacao-20261125`)
- **HEAD de referência deste parecer:** `8b4d92729e` + working tree suja (2.127 entradas — PEND-140)

## Veredito

**APROVADO_COM_RESSALVAS** — a execução da onda é íntegra (8/8 tarefas, evidência arquivo:linha,
zero escrita não autorizada, desvio de escopo `src/lib`→`src/features` honestamente registrado).
Os achados P0 são reais e foram confirmados por verificação independente. **Porém, a remediação
verificada existe somente na working tree não commitada** — o HEAD commitado ainda contém os
defeitos. Ressalvas bloqueantes abaixo.

## Verificação independente dos achados P0 (estado real)

| # | Achado da onda | Estado no HEAD commitado `8b4d9272` | Estado na working tree |
|---|---|---|---|
| 1 | Fila `bitrix-webhook-inbound` sem consumer | **CONFIRMADO ABERTO** — `git show HEAD:src/bootstrap/workers.ts` registra sync/outbound/purge, sem consumer inbound | Corrigido (ONDA-021 P0-01, `workers.ts:51,139`) — **não commitado** |
| 2 | Anti-ban WhatsApp dead code | **CONFIRMADO ABERTO** — `git show HEAD:whatsapp.service.ts` sem `whatsAppAntiBanThrottler`/`sendPresenceUpdate` | Corrigido (`whatsapp.service.ts:534-546`) — **não commitado** |
| 3 | `discoverCnpjByName` empresa errada | Corrigido em WT: `cnpjDiscovery.ts` (untracked) reescreve com verificação BrasilAPI + score + estado `divergente` fail-closed | Novo arquivo não commitado |
| 4 | IDs/links de calendário fabricados | **CONFIRMADO ABERTO** — `git show HEAD:autonomousSdr.service.ts:145` ainda gera `googleMeetLink` via `randomUUID()` fabricado | Corrigido em WT (campos omitidos de propósito, comentário explícito) — **não commitado** |

## Ressalvas

**Bloqueantes:**
- R1 (P0): Nenhuma das 4 correções P0 está commitada. Estão na working tree sob PEND-140 —
  risco de perda total. O parecer não pode ser lido como "P0 resolvidos": estão "resolvidos
  em disco, desprotegidos". Gate de integração DEVE condicionar-se ao commit temático.
- R2 (P1, residual): `Company.qsa` (sócios = PII LGPD) permanece `Json?` sem cifragem em
  `prisma/schema.prisma:229`. `EmailMessage.subject/body` permanecem `String?` em texto puro
  (`schema.prisma:3703-3704`); existe `scripts/security/backfill-emailmessage-pii.ts` (untracked)
  e handoff `05-para-01-emailmessage-cold-email-schema.md` — trabalho em curso, não concluído.

**Não bloqueantes:**
- R3: `bitrixSyncStatus='syncing'` sem TTL, IMAP inexistente, `recordOutboundEmailMessage` órfão,
  `detectBitrixLocalDrift` sem chamador, `ExternalCrmStageMapping` órfão, extração Bitrix em
  memória — P1s confirmados, seguem abertos; devem permanecer no inventário (PEND-141+).

## Limitações declaradas

- Não reexecutados os 8 relatórios individuais linha a linha; verificação por amostragem dos
  achados P0 + confirmação depositada em git objects.
- Comportamento de providers reais (429 Google, expiração Graph, ban Baileys) segue
  NÃO VERIFICADO — depende de credenciais/sandbox.

## Recomendação

Fechar ONDA-012 como executada. Manter NO-GO de homologação para o escopo de integrações até:
(a) PEND-140 resolvido com commits das correções ONDA-021/022; (b) cifragem `qsa`/`EmailMessage`
concluída; (c) handoffs P1 triados pelo Agente 00.
