# Reteste pós-auditoria — Landing BIRTHUB 360 v7

**Quem:** coordenador (não o executor, não o auditor).
**Data:** 2026-12-06.
**Script:** `/tmp/v7_post_audit_retest.mjs` (driver CDP Node sem dependências, Chromium do cache do Playwright, servidor `python3 -m http.server` na pasta v7).
**Correções aplicadas antes do reteste (só em `index.html`):**
- P1-1 (Silas): `.feed-bar` com `flex-wrap:wrap` (+ comentário).
- P2-1 (Silas): `.demo-form input::placeholder` sem `opacity:.7` (opacidade 1).
- P2-4 (Silas): botão `#theme-btn` no HTML estático com `aria-label="Ativar tema escuro"` e `aria-pressed="false"` (tema claro padrão).

## Resultados

| Verificação | Resultado |
|---|---|
| Botão de tema (HTML estático, sem JS) | `aria-label="Ativar tema escuro"`, `aria-pressed="false"`, tema `light` — PASS |
| Placeholder `#demo-email` | cor `#4E5B85`, opacidade 1, fundo `#F4F7FB`, contraste **6,19:1** (antes 3,19:1) — PASS |
| Overflow 1440 px | `scrollWidth == innerWidth` (1440) — PASS |
| Vídeo | `autoplay=false`, `loop=false`, `preload="none"`, `controls=true` — PASS |
| Feed-bar 320 px | badge 180/180, texto 257/257, controles 164/164, badge "auditável" 102/102 — todos 100% visíveis, sem overflow — PASS |
| Feed-bar 360 px | badge 180/180, texto 270/270, controles 164/164, "auditável" 102/102 — PASS |
| Feed-bar 390 px | badge 180/180, texto 270/270, controles 164/164, "auditável" 102/102 — PASS |
| Erros de console / exceções | **0** — PASS |

## Não corrigido neste reteste (decisão pendente)

- **P1-2 (Silas):** "resposta em até 1 dia útil" (`.demo-note` e corpo do mailto) contradiz o bloqueio de formulário sem destinatário. Texto herdado verbatim do oficial — mantido até decisão do Marcelo (remover ou manter conscientemente). Registrado no README.
- **P2-2, P2-3, P2-5:** registrados no README; P2-5 já mitigado pelo botão "Continuar ↓" se ocultar perto do fim da página.
