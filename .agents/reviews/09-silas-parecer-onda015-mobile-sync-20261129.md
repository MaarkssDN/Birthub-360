# PARECER 09-SILAS — ONDA-015 (Mobile Sync, Idempotência, Segurança & G-CAP-01)

- **Data:** 2026-11-29
- **Auditor:** Agente 09 (Silas) — Auditor Independente e Gate Final
- **Branch / Commit auditado:** `fix/onda015-mobile-sync-security` @ `234ec026fc` (integrado em `feat/consolidacao-ondas-p0-20261129` @ `6b1c711c7a`)
- **Base de referência:** `14656580bf` (`main`)

## Veredito

**APROVADO_COM_RESSALVAS** — alterações cirúrgicas (P2/P3), alinhadas ao domínio Mobile/Bug Report e com cobertura de testes unitários para os novos invariantes.

## Evidências Verificadas no Diff (`234ec026fc`)

| Item | Arquivo | Verificação |
| :--- | :--- | :--- |
| Desativação de backup ADB | `android/app/src/main/AndroidManifest.xml:11` | `android:allowBackup="false"` aplicado corretamente. |
| Sanitização de URL em bug reports | `src/features/bug-reports/bugReport.api.ts:21-53` | `sanitizeReportUrl` remove query params sensíveis (`token`, `access_token`, `refresh_token`, `id_token`, `auth`, `code`, `secret`, `apikey`, `api_key`, `password`, `jwt`, `session`) e hash sensível, com fallback regex seguro. Coberto por `tests/unit/features/bug-reports/bugReport.api.test.ts`. |
| Idempotência no outbox mobile | `src/features/mobile/offlineSync.service.ts:171,196-215,502,745-752` | Define `IDEMPOTENCY_HEADER_NAME = 'X-Idempotency-Key'`, `generateIdempotencyKey()`, backfill em `loadFromStorage()`, e propaga `headers` em `defaultApiClient` (`post`/`put`/`patch`/`delete` compatíveis com `src/lib/api.ts`). |
| Isolamento multi-tenant no storage | `src/features/mobile/offlineSync.service.ts:372-374` | Namespacing de `storageKey` e `idMapKey` por `:${options.tenantId}` quando informado. |
| Checklist nativo | `docs/mobile/G-CAP-01-CHECKLIST.md` | Procedimento objetivo e verificável para `npx cap sync android/ios`. |

## Ressalvas (Não-Bloqueantes)

1. **Execução local de testes:** `node_modules` ausente na worktree de auditoria (`audit_independent_works`), portanto `vitest` não foi reexecutado nesta sessão; aprovação baseada em inspeção integral do diff e contrato de `src/lib/api.ts`.
2. **`tenantId` opcional:** quando `options.tenantId` não é passado ao construtor de `OfflineSyncService`, a chave padrão sem sufixo ainda é usada; recomenda-se exigir `tenantId` em fluxos autenticados futuros.
3. **`cap sync` nativo:** execução de `npx cap sync android/ios` permanece dependente de runner com Android SDK / macOS+Xcode.
