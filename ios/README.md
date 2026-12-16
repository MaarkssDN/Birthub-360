# iOS — build, assinatura e publicação (83 · Ceci)

Bundle ID: `br.com.birthhub360.prospector`. Nenhum segredo vive neste
repositório: certificados/perfis vêm do Fastlane Match (repositório privado)
e credenciais de variáveis de ambiente/secrets de CI.

## Pipelines

| Workflow | Uso | Assinatura |
|---|---|---|
| `.github/workflows/ios-build.yml` | validação de compilação (manual) | sem assinatura — `.xcarchive` não instalável |
| `.github/workflows/ios-release.yml` | TestFlight/App Store (manual, environment `ios-release`) | assinado via Match, falha fechado sem secrets |

## Configuração necessária (fora do código)

Variável do repositório:

- `vars.CAPACITOR_SERVER_URL` — origem HTTPS real do backend (com DNS válido).

Secrets do environment `ios-release`:

- `APPLE_TEAM_ID`, `MATCH_GIT_URL`, `MATCH_PASSWORD`
- `APP_STORE_CONNECT_API_KEY_ID`, `APP_STORE_CONNECT_API_ISSUER_ID`,
  `APP_STORE_CONNECT_API_KEY_CONTENT` (defina
  `APP_STORE_CONNECT_API_KEY_BASE64=1` se o conteúdo estiver em base64)

## Verificação de estado (sem macOS/credencial)

```bash
node scripts/verify-ios-state.mjs
```

Confere bundle ID consistente, permissões do Info.plist, travas do
Fastlane/workflows, `.gitignore` de assinatura e drift de plugins SPM
(avisos). Roda também no gate do `ios-build.yml`.

## Fastlane (a partir de `ios/`)

```bash
bundle install
bundle exec fastlane ios checks                  # pré-voo somente leitura
bundle exec fastlane ios sync_certificates        # somente leitura
ALLOW_MATCH_WRITE=1 bundle exec fastlane ios renew_certificates
CONFIRM_IOS_PUBLISH=1 bundle exec fastlane ios beta     # TestFlight
CONFIRM_IOS_PUBLISH=1 bundle exec fastlane ios release  # App Store
```

Publicação e renovação de certificados exigem confirmação explícita por
variável de ambiente; sem ela as lanes abortam.

## Antes da primeira submissão

- Revisar `App/App/PrivacyInfo.xcprivacy` e os rótulos de privacidade da App
  Store contra a coleta real de dados do app/web.
- `App/App/App.entitlements` está vazio: capabilities (push, associated
  domains) só entram junto do provisioning profile correspondente.
- O plugin `@capacitor-community/speech-recognition` 7.0.1 é somente
  CocoaPods (sem `Package.swift`) e não entra no projeto SPM do Capacitor 8;
  reconhecimento de voz nativo no iOS exige plugin compatível com SPM/Cap 8.
