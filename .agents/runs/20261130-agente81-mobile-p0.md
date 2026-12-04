# Relatório — Agente 81 (Enzo) · Mobile P0 · PEND-181/PEND-183

- MISSÃO_ID: `B360-AGENTE81-MOBILE-P0-20261130`
- Data: 2026-11-30
- Worktree/branch: `D:\Github\Birthub-360-worktrees\agente81-mobile-p0` → `fix/mobile-p0-pend181-183`
- Base: `ae395c348e` (`integracao/candidata-consolidada-20261129`)
- Commit: `be7427e2ae` — `fix(mobile): registrar plugins Capacitor e restaurar contratos PEND-181/PEND-183`
- Escopo: somente worktree exclusiva; sem push/merge/deploy/force-push/reset/clean/prune/gc; sem builds Android/iOS pesados; sem alterar signing.

## 1. Causa raiz encontrada

### PEND-183 — regressão mobile/testes

A base consolidada continha o merge `6b1c711c7a` de `fix/onda015-mobile-sync-security`, mas **não** continha o trabalho real de `onda-034/t03-contratos` (`e41631fdf6` + `44305ba668`):

- `src/mobile/deeplinks/handler.ts` ainda testava `birthhub:` e um mapa fixo de 5 hosts, divergente do scheme real `birthhub360://<tab>` e dos `VALID_TABS` nativos.
- `src/mobile/offline/sync.ts` não rejeitava `base` de entidade/tenant divergente e preservava chaves `undefined` no merge field-level.
- Faltavam os testes de contrato `tests/unit/mobile/deeplinksHandler.test.ts` e `src/mobile/offline/__tests__/sync.test.ts`.

Correção aplicada por transplante cirúrgico dos commits da branch órfã para esta worktree.

### PEND-181 — plugins Capacitor / cap sync / server.url

- `package.json` já tinha `@capacitor/filesystem`, `@capacitor/share` e `@capacitor-community/speech-recognition`, mas `android/capacitor.settings.gradle` e `android/app/capacitor.build.gradle` continham apenas `:capacitor-android` — evidência de que `cap sync`/`cap update` nunca tinha sido executado após a inclusão dos plugins.
- `capacitor.config.ts` declarava `plugins.SplashScreen` e `plugins.StatusBar`, mas os pacotes `@capacitor/splash-screen` e `@capacitor/status-bar` não estavam instalados — configuração morta.
- iOS usa SPM (`ios/App/CapApp-SPM/Package.swift`); antes do sync só dependia de `capacitor-swift-pm`.
- `server.url` default é `https://app.birthhub360.com.br`, porém o DNS não resolve (NXDOMAIN via 1.1.1.1 em 2026-11-30). A produção atual documentada é EC2 manual em `docs/operations/DEPLOY_EC2.md` / `docs/security/AUDITORIA_SEGURANCA_PUBLICACAO_AWS_FASE04.md`, acessível por IP/HTTP na porta 3024; HTTP não serve para release Android porque `android/app/src/main/AndroidManifest.xml` não declara `usesCleartextTraffic`.

## 2. Alterações realizadas

Commit `be7427e2ae` (13 arquivos, +440/-35):

- `android/capacitor.settings.gradle` e `android/app/capacitor.build.gradle`: regenerados via `npx cap sync android`; agora incluem `:capacitor-community-speech-recognition`, `:capacitor-filesystem`, `:capacitor-share`, `:capacitor-splash-screen` e `:capacitor-status-bar`.
- `ios/App/CapApp-SPM/Package.swift`: regenerado via `npx cap sync ios`; agora depende de `CapacitorFilesystem`, `CapacitorShare`, `CapacitorSplashScreen` e `CapacitorStatusBar` via pacotes SwiftPM locais em `node_modules`.
- `package.json` / `package-lock.json`: adicionados `@capacitor/splash-screen@^8.0.2` e `@capacitor/status-bar@^8.0.4` para tornar viva a config já existente de splash/status bar.
- `capacitor.config.ts`: comentários atualizados — produção atual é EC2 manual, domínio canônico ainda sem DNS/HTTPS; builds reais devem exportar `CAPACITOR_SERVER_URL` (guard de CI já existente mantido).
- `src/mobile/deeplinks/handler.ts`: contrato unificado `birthhub360://<tab>` + App Links `https?://.../app/<tab>[/...]`, validando contra `ACTIVE_NAV_TABS`.
- `src/mobile/offline/sync.ts`: merge field-level agora rejeita `base` divergente de `local`/`remote` em `id`/`tenantId` e remove chaves `undefined` do resultado.
- `src/lib/nativeSpeech.ts`: `createSpeechRecognition()` agora retorna `null` no nativo quando `Capacitor.isPluginAvailable('SpeechRecognition')` é falso — evita oferecer microfone no iOS, onde o plugin upstream não tem `Package.swift`/SPM.
- Testes: adicionados `tests/unit/mobile/deeplinksHandler.test.ts` e `src/mobile/offline/__tests__/sync.test.ts`; ajustados `tests/unit/mobile/onda3MobileSquad80.test.ts`, `src/lib/__tests__/nativeSpeech.unit.test.ts`.

## 3. Verificações executadas

- `npm install` + `npm install @capacitor/splash-screen@^8.0.2 @capacitor/status-bar@^8.0.4`: OK (warnings tar/ENOENT do npm em `elevenlabs`, mas pacotes instalados e lock atualizado).
- `npm run build`: OK (Vite + server bundle + verify:pwa-precache; 296 entradas de precache).
- `npx cap sync android`: OK — 5 plugins encontrados e registrados.
- `npx cap sync ios`: OK com warning — `@capacitor-community/speech-recognition` não tem `Package.swift`; filesystem/share/splash/status registrados via SPM.
- Vitest unitário focado: **6 arquivos / 52 testes passaram**
  - `tests/unit/mobile/deeplinksHandler.test.ts`
  - `tests/unit/mobile/onda3MobileSquad80.test.ts`
  - `src/mobile/offline/__tests__/sync.test.ts`
  - `src/features/mobile/__tests__/offlineSync.idempotency.test.ts`
  - `src/lib/__tests__/nativeSpeech.unit.test.ts`
  - `src/lib/__tests__/nativeDownload.unit.test.ts`
- Vitest paridade de tabs nativos: **2 arquivos / 4 testes passaram** (`tests/unit/navigation/android-valid-tabs-parity.test.ts`, `ios-valid-tabs-parity.test.ts`).
- `npx biome format --write` + `npx biome lint` nos arquivos TS alterados: OK.
- `npm run lint` (`biome lint src`): exit 0; 1519 warnings/2 infos preexistentes, nenhum erro.
- `git diff --check`: OK.
- `npx prisma generate` executado para habilitar typecheck.
- `npx tsc --noEmit`: **falha por erro preexistente fora do escopo** — `src/features/cadence/infra/PrismaCalendarSchedulerPort.ts(75,9)` TS2322 (`googleEventId: string | null` vs `string`). Nenhum erro nos arquivos alterados por esta missão.

## 4. Pendências/bloqueios honestos

1. **DNS/HTTPS de produção (PEND-181 residual):** `app.birthhub360.com.br` ainda é NXDOMAIN; IP/HTTP da EC2 não é adequado para `server.url` de release Android (cleartext bloqueado no manifest release). Necessário decisão/infra de domínio + TLS antes de build mobile de produção sem `CAPACITOR_SERVER_URL` explícita.
2. **iOS speech recognition:** `@capacitor-community/speech-recognition@7.0.1` não possui `Package.swift`; o CLI registrou o plugin no Android, mas no iOS SPM ele fica fora do `Package.swift` e `createSpeechRecognition()` passa a retornar `null` quando a bridge não o registra. Para suportar voz nativa no iOS será preciso upstream SPM ou pacote local/CocoaPods — fora do escopo cirúrgico desta missão.
3. **Builds nativos Android/iOS:** não executados (sem toolchain/SDK/Xcode no ambiente e fora do escopo). A validação foi via `cap sync`, manifests/gradle/SPM gerados e testes unitários.
4. **Typecheck global:** permanece o erro preexistente citado acima; recomendo handoff ao dono de `src/features/cadence/**` se ainda não estiver coberto por outra frente.

## 5. Estado final

- Branch `fix/mobile-p0-pend181-183` commitada em `be7427e2ae`, worktree limpa.
- Nenhum push/merge/deploy realizado.
- Lock da missão atualizado para ENCERRADA neste relatório.
