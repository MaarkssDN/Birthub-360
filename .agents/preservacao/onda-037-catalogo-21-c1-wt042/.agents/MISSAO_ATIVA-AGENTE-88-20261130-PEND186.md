# MISSAO_ATIVA — AGENTE 88 · SASHA · PEND-186 SEGURANÇA MOBILE (30/11/2026)

- MISSÃO_ID: B360-AGENTE88-PEND186-20261130
- PAPEL: Agente 88 — Sasha (Segurança Mobile e Biometria) — EXECUÇÃO
- INÍCIO: 2026-11-30 (-03:00) · EXPIRAÇÃO: +4h
- ORIGEM: ordem do orquestrador (missão PEND-186) — 3 achados ALTOS de segurança mobile:
  `allowBackup=true` expõe storage/WebView; bugReport envia window.location.href com `?token=` +
  `localStorage['token']` lido em 8+ pontos sem purge; Sentry/PostHog sem PII scrubbing;
  Keychain/Keystore/biometria dead code. Handoffs relacionados Squads 80/90/95.
- ESCOPO FECHADO: `android/app/src/main/AndroidManifest.xml`,
  `src/features/bug-reports/**`, `src/lib/monitoring/sentry.ts`,
  `src/lib/analytics/posthog-client.ts`, `src/mobile/security/storage.ts`,
  `src/contexts/AuthContext.tsx`, `src/main.tsx` (+ testes diretamente necessários).
- BASE: `ae395c348e` (`integracao/candidata-consolidada-20261129`) — já contém o merge
  `6b1c711c7a` de `fix/onda015-mobile-sync-security` (ONDA-015). Verificado: `allowBackup`
  já está `"false"` nessa base; `bugReport.api.ts` já sanitiza query params sensíveis no
  cliente; a persistência server-side de `context.url` e o purge de `localStorage['token']`
  são os gaps reais.
- WORKTREE/BRANCH: `D:\Github\Birthub-360-worktrees\onda-015-pend186` →
  `onda-015/pend186-mobile-security` @ base `ae395c348e`.
- PROIBIÇÕES: sem push/merge/deploy/force-push/reset/clean/prune/gc; nunca `git add -A`/`git add .`;
  commit só por lista explícita; não tocar checkout principal nem outras worktrees; sem
  refatoração oportunista; não remover `src/mobile/security/storage.ts` (artefato protegido
  do PR#485 — ver `.agents/runs/genesis-consolidacao-20261121/`); sem alterar signing/keystore.
- RELATÓRIO: `.agents/runs/20261130-agente88-pend186.md`.
- ENCERRAMENTO: status ENCERRADA (data, SHA). NUNCA apagar o lock.
- STATUS: ENCERRADA (2026-11-30 — HEAD `dcd650838d` em `onda-015/pend186-mobile-security` @ base `ae395c348e`; relatório: `.agents/runs/20261130-agente88-pend186.md`. Resultado: allowBackup já `false` (evidenciado); bugReport com redactText server-side + blocklist ampliada; purge de tokens legados no bootstrap/logout; Sentry sendDefaultPii+beforeSend e PostHog sanitize_properties; storage.ts wired (deixa de ser dead code) sem remover artefato PR#485. Testes novos 8/8 + relacionados todos PASS; biome limpo; tsc com 1 erro pré-existente não relacionado (cadence). Lock preservado, não apagado.)
