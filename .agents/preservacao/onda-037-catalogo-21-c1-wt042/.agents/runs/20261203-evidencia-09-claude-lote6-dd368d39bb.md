# Evidência 09 (Claude) — LOTE 6 `dd368d39bb` (validação completa, gravada por etapa)
Runtime: Claude (mesma família do executor; exceção humana de 2026-12-03). Worktree detached no C: `C:/Users/Marcelo/birthub-wt/audit-09-l6` @ `dd368d39bb`; `node_modules` copiado de `valida-lote-3` (lockfile `63ec1fe4a0`, igual ao do SHA). `MEILI_MASTER_KEY=ci-test-meili-key`, vitest com 1 worker. **Não é parecer.**

| Etapa | Comando | Resultado | Detalhe | Hora |
|---|---|---|---|---|
| Já medido (D:, antes da troca) | vitest direcionado backup+drift+hotspots; check:hotspots | exit 0 | tsc exit 0 (30 min), biome lint 0, format CI 0, hotspots 0 | 17:12 |
| node_modules | robocopy do lockfile 63ec1fe4a0 | exit 0 | cópia concluída | 17:16 |
| tsc | tsc --noEmit | exit 0 | 0 linhas de erro | 17:18 |
| lint:architecture | npm run lint:architecture | exit 1 |   error no-cross-feature-imports: src/features/integrations/whatsapp/whatsapp.service.ts → src/features/cadence/domain/businessWindow.ts;x 1 dependency violations (1 errors, 0 warnings). 2121 modules, 6957 dependencies cruised.; | 17:19 |
| security | vitest.security.config.ts | exit 0 |  Test Files  3 passed (3);      Tests  40 passed (40); | 17:19 |
| unit fatia 1 | vitest src/features | exit 0 | src/features... | arquivos 1091, testes 3021/3021, falhas 0, puladas 0 | 17:43 |
| unit fatia 2 | vitest src/lib src/shared src/components src/bootstrap src/mobile src/config src/contexts src/hooks src/i18n src/middleware src/pages src/services src/utils src/api src/App | exit 0 | src/lib src/shared src/components src/bootstrap src/mobile s... | arquivos 353, testes 862/862, falhas 0, puladas 0 | 17:50 |
| unit fatia 3 | vitest tests/unit/ai tests/unit/audit tests/unit/auth tests/unit/bootstrap tests/unit/brand tests/unit/cadence tests/unit/calendar tests/unit/ci tests/unit/commercial-intelligence tests/unit/components tests/unit/config tests/unit/contracts tests/unit/db tests/unit/design-system tests/unit/features | exit 0 | tests/unit/ai tests/unit/audit tests/unit/auth tests/unit/bo... | arquivos 1236, testes 3366/3367, falhas 0, puladas 1 | 18:25 |
| unit fatia 4 | vitest tests/unit/gamification tests/unit/governance tests/unit/helpers tests/unit/hooks tests/unit/infra tests/unit/integrations tests/unit/intelligence tests/unit/knowledge tests/unit/layout tests/unit/lib tests/unit/market-intelligence tests/unit/metrics tests/unit/mobile tests/unit/navigation tests/unit/observability tests/unit/prisma tests/unit/proposals tests/unit/pwa tests/unit/queue tests/unit/runtime tests/unit/sales-orchestration tests/unit/scripts tests/unit/security tests/unit/services tests/unit/shared tests/unit/social-selling tests/unit/tactical tests/unit/ui tests/unit/utils tests/unit/voice-hub tests/unit/voice-reconciliation tests/unit/ai-voice tests/unit/architecture | exit 0 | tests/unit/gamification tests/unit/governance tests/unit/hel... | arquivos 575, testes 1569/1569, falhas 0, puladas 0 | 18:36 |

**FIM** 18:36

## Resumo da evidência (09, runtime Claude; não é parecer)
- **tsc** 0 erros; **biome lint** 0 e **format CI (LF)** 0 (medidos antes no D:); **security gate** 40/40.
- **Unit completa em 4 fatias (1 worker, no C:)**: 3021/3021 + 862/862 + 3366/3367 (1 pulado, declarado no código) + 1569/1569 = **8.818 testes aprovados, 0 falhas**; nenhum worker caiu.
- **lint:architecture**: exit 1 só pela violação **pré-existente** `whatsapp.service.ts → cadence/domain/businessWindow.ts` (corrigida na consolidação); nenhuma nova (2121 módulos).
- **check:hotspots** exit 0. Testes de backup-encrypted, drift OpenAPI (2) e hotspots: aprovados.
- **NÃO EXECUTADO**: `test:integration` completo (Postgres), e2e, `npm run build`, `npm audit`.
- Nota: as fatias podem repetir alguns arquivos entre si; a contagem é por execução.
