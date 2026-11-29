# PARECER 09-SILAS — ONDA-015 (Mobile e PWA)

- **Data:** 2026-11-28 · **Auditor:** Agente 09 (Silas)
- **Objeto:** `RELATORIO-CONSOLIDADO-ONDA-015.md` — 1 CONCLUÍDA c/ gap P0, 2 BLOQUEADAS
  por ambiente, 1 PARCIAL, 1 INCOMPLETO, 3 CONCLUÍDAS c/ ressalvas

## Veredito

**APROVADO_COM_RESSALVAS** — a onda foi honesta sobre o que o ambiente permitiu
verificar e o que ficou bloqueado (JDK/SDK, device, macOS, keystore). Nenhum veredito
foi inflado.

## Verificação independente

- **Regressão T05 confirmada**: `src/features/mobile/offlineSync.service.ts` contém
  **0** ocorrências de `X-Idempotency-Key`/`tenantId`, enquanto
  `offlineSync.idempotency.test.ts` os importa — a suíte está estruturalmente quebrada
  nesta branch (entregas anteriores do agente 85 ausentes). Confirmado por grep nesta
  sessão.
- **T08 segurança — 3 achados ALTA plausíveis**: `allowBackup="true"`, vazamento de
  `?token=` via `window.location.href` em bugReport, `localStorage['token']` em 8+ pontos
  — todos coerentes com a arquitetura Capacitor descrita; nenhum corrigido (read-only).
- T01 gap P0 (plugins não sincronizados nativamente, `cap sync` nunca executado) —
  consistente com a ausência de evidência de build nativo no repo.

## Ressalvas

- R1 (P0): entrega mobile está **bloqueada por toolchain** — sem JDK/SDK/macOS/keystore,
  nada de store/release pode ser homologado. Decisões humanas pendentes: keystore,
  Apple Developer, `CAPACITOR_SERVER_URL`, DNS/backend.
- R2: suíte offlineSync quebrada + outbox wired só para áudio de campo + RxDB morto =
  offline-first é promessa, não produto.
- R3: contatos do dispositivo inexistentes (lacuna total) — feature presumida ausente.
- R4: 3 achados ALTA de segurança mobile sem correção — `allowBackup` e token em
  bugReport são correções baratas de alto impacto; priorizar.

## Recomendação

Aceitar a onda. **Não liberar** ondas dependentes de build mobile (a própria onda o
proíbe — correto). Manter PEND-081 (push end-to-end inexistente) aberto. As correções
T06/T08 propostas devem virar missão de correção autorizada, não ficam como "sugestão".
