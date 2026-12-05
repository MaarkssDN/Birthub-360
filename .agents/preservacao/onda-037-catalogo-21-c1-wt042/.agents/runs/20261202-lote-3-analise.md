# RELATÓRIO DE ANÁLISE — LOTE 3 · Contratos, filas e runtime

- Data: 2026-12-02 · Agente: 23 — Pina (sessão secundária do lote)
- Base de todos: `integracao/onda-025-main` @ `ca8662b68a`
- Método: `git cherry`/`diff --stat`/`merge-tree --write-tree` pelas refs; worktrees listadas verificadas SOMENTE-LEITURA (todas limpas, `status --porcelain` vazio, HEADs conferem com o mapa). Branch sem worktree analisada só pela ref.
- Varredura: gitleaks 8.30.1 nos 4 ranges `ca8662b68a..<branch>` → **no leaks found** em todos. PII/fixtures: apenas valores sintéticos (`example.com`, `fake-jid`, telefones `+5511999…` de teste) — limpo.

## Tabela resumo

| branch | HEAD | commits novos (+) | já equivalentes (-) | arquivos | conflitos previstos | parecer 09 | categoria | motivo |
|---|---|---|---|---|---|---|---|---|
| `onda-034/t03-contratos` | `44305ba668` | 2 | 0 | 8 (+809/−27) | 2 testes mobile (add/add) | ONDA-034-orfaos: APROVADO COM RESSALVAS **no SHA** | **ENTRA** | deeplink `birthhub360://` + idempotência outbox offline; ressalvas: vitest não executado na época + colisões conhecidas com `onda-035/mobile-pwa` (ver riscos) |
| `onda-034/t04-consolidar` | `65d6e531f3` | 4 | 0 | 15 (+166/−36) | 3 arquivos CNPJ/prospecting (content) | ONDA-034-orfaos: APROVADO COM RESSALVAS **no SHA** | **ENTRA** | `@deprecated` em implementações paralelas Bitrix/CNPJ/webhookIdempotency + consolidação `universalMeetingsTool`→GoogleCalendar + gate de nome Receita p/ CNPJ scraping |
| `harvest/044-b-onda034-t02-schedulers` | `49333b3406` | 1 | 0 | 4 (+46/−0) | nenhum | ONDA-044-HARVEST-6SHAs: APROVADO **no SHA** | **ENTRA** | wiring dos schedulers voice-hub (retention LGPD + SLA) atrás de `VOICE_HUB_SCHEDULERS_ENABLED` (default off); menor risco do lote |
| `onda-022/pend135-whatsapp-consent` | `62b120b038` | 5 | 1 | 27 (+2425/−87) | 5 arquivos whatsapp/opt-out/baileys + 1 teste (content/add-add) | ONDA-022-P2: APROVADO COM RESSALVAS em `e7f5dd9` (HEAD = +1 commit docs); ONDA-035: APROVADO p/ `0ad803184c` | **ENTRA COM PARECER** | consentimento opt-in WhatsApp (PEND-135) + preservação ONDA-022/035; HEAD nunca auditado isoladamente — delta vs SHA auditado é docs-only, mas o 09 deve confirmar |

Nenhuma branch JÁ DENTRO, FORA ou DECISÃO HUMANA. Sem duplicatas internas no lote.

## Ordem proposta de integração (dependências primeiro; sem lockfile no lote)

1. `harvest/044-b-onda034-t02-schedulers` — isolada, zero conflitos, menor risco.
2. `onda-034/t03-contratos` — conflitos só em 2 arquivos de teste (add/add).
3. `onda-034/t04-consolidar` — conflitos em 3 arquivos de conteúdo CNPJ/prospecting.
4. `onda-022/pend135-whatsapp-consent` — maior volume e mais conflitos; por último.

## Riscos e pontos de atenção

1. **Onda congelada**: `onda-034/*` está na lista de ondas congeladas do `00-LEIA-PRIMEIRO.md` ("salvo descongelamento humano"). A inclusão no LOTE-3 pelo Orquestrador Humano é tratada como descongelamento específico — **confirmar no aceite `02-ACEITE-LIBERACAO.md`**.
2. **Colisões cross-onda já diagnosticadas pelo 09** (parecer ONDA-034-orfaos): `cnpj.util.ts` também é tocado por `onda-035/integracoes-p0`; 3 arquivos mobile de t03 colidem com `onda-035/mobile-pwa`. Se essas branches entrarem em outros lotes, a resolução fica para a consolidação — registrar no relatório de integração.
3. **`worker.ts` / `src/bootstrap/workers.ts`** (slot exclusivo 23↔24): o branch de schedulers adiciona 2 workers (`call-log-retention`, `platform-sla-check`). Após integrar, rodar `tests/unit/architecture/worker-registry-parity.test.ts` e o `tests/unit/bootstrap/shutdown.test.ts` alterado.
4. **pend135 é branch de preservação** que carrega conteúdo de ONDA-022 (privacidade/opt-out/cadência) e um commit de preservação ONDA-035 (`0ad803184c`). Possível sobreposição de patch-id com branches de outros lotes (ex.: segurança/LGPD do Lote 1) — conferir `git cherry` cruzado na integração.
5. **Testes pendentes**: os pareceres 034/022 declaram vitest/tsc não executados ou parcialmente executados no host. A validação NVMe do passo 03 é obrigatória, com ênfase em: mobile offlineSync/deeplinks (t03), CNPJ/enrichment/Bitrix (t04), `worker-registry-parity` + shutdown (schedulers), whatsapp consent/opt-out/baileys (pend135).
6. **Donos a consultar**: 20 Ciro (contratos), 24 Ivo (filas/workers — slot 23↔24), 56 Luna (whatsapp/baileys), 69 Eli (opt-out), 85 Bóris (`src/mobile/offline`), 84 Pia (`src/mobile/deeplinks`), 11 Pietro/12 Vera (se schema/migrations forem tocados na resolução).

## Evidências

- `git cherry -v ca8662b68a <branch>` por branch (contagens acima; 1 commit "-" em pend135 = `d9ea45cefe`, formatação LeadUseCases já equivalente na base).
- `git merge-tree --write-tree ca8662b68a <branch>`: conflitos listados na tabela.
- Worktrees: `onda-034-t03`, `onda-034-t04`, `onda-022-pend135` — `status --porcelain` vazio, HEADs = SHAs do mapa. Nada não-commitado a registrar.
- Pareceres: `.agents/reviews/09-parecer-ONDA-034-orfaos.md`, `09-parecer-ONDA-044-HARVEST-6SHAs-20261201.md`, `09-parecer-ONDA-022-P2-e7f5dd9-20261201.md`, `09-parecer-REAUDITORIA-ONDA-022-e7f5dd9-20261130.md`, `09-parecer-ONDA-035-PEND140.md`.
