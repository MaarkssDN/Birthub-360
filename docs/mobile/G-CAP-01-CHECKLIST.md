# Checklist G-CAP-01 — Gate de Sincronização Nativa (`cap sync`)

- **Gate ID:** `G-CAP-01`
- **Responsável:** Agente 81 (Enzo — Core Capacitor e Plugins Nativos) / Squad 80 (Mobile)
- **Objetivo:** Garantir que alterações em `capacitor.config.ts`, plugins Capacitor, permissões nativas (`AndroidManifest.xml` / `Info.plist`) e bundle web (`dist/`) estejam sincronizadas com os projetos nativos `android/` e `ios/` antes de qualquer build de homologação ou release.

## 1. Pré-requisitos de Ambiente (Bloqueadores Externos quando ausentes)

| Item | Android | iOS | Verificação |
| :--- | :--- | :--- | :--- |
| Node.js 22.x + dependências | Sim | Sim | `node -v && npx cap --version` |
| Build web atualizado (`dist/`) | Sim | Sim | `npm run build` (exit 0) |
| JDK 17+ e Android SDK | Sim (build Gradle) | Não | `java -version` / `ANDROID_HOME` |
| macOS + Xcode + CocoaPods | Não | Sim | `xcodebuild -version` / `pod --version` |
| `CAPACITOR_SERVER_URL` definida (se CI/prod) | Sim | Sim | `echo $CAPACITOR_SERVER_URL` (obrigatória se `CI=true` e `NODE_ENV=production`) |

## 2. Checklist Obrigatório antes de `npx cap sync`

1. **Configuração de Servidor (`capacitor.config.ts`)**:
   - Confirmar `appId: 'br.com.birthhub360.prospector'` e `appName: 'Birth Hub 360'`.
   - Confirmar que `CAPACITOR_SERVER_URL` aponta para origem HTTPS válida em produção (nunca `http://` em release).
2. **Manifest e Segurança Android (`android/app/src/main/AndroidManifest.xml`)**:
   - `android:allowBackup="false"` confirmado no nó `<application>`.
   - `usesCleartextTraffic` ausente no manifest de release (isolado apenas em `android/app/src/debug/AndroidManifest.xml`).
   - Permissões declaradas correspondem estritamente a usos reais (`INTERNET`, `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`).
3. **Dependências e Plugins Capacitor (`package.json`)**:
   - Versões de `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, `@capacitor/ios` e plugins alinhadas na mesma major.
4. **Build Web**:
   - Executar `npm run build` para gerar `dist/` atualizado antes do sync.

## 3. Execução do Gate `G-CAP-01`

```bash
# 1. Gerar bundle web atualizado
npm run build

# 2. Sincronizar projetos nativos (Android / iOS)
npx cap sync android
# Em macOS:
npx cap sync ios

# 3. Validar ausência de drift nos diretórios nativos
npx cap doctor
git status --short android/ ios/
```

## 4. Critérios de Aceite

- [ ] `npm run build` concluído sem erros e `dist/` atualizado.
- [ ] `npx cap sync android` executado com exit code `0` após última alteração de `capacitor.config.ts` ou plugins.
- [ ] `npx cap sync ios` executado em runner macOS com exit code `0` (bloqueado em Windows/Linux sem macOS).
- [ ] `npx cap doctor` sem erros críticos de versão de plugins.
- [ ] Diff resultante em `android/` e `ios/` revisado e commitado antes de disparar `assembleRelease` / archive Xcode.
- [ ] Nenhum segredo, keystore (`.jks`/`.keystore`) ou certificado (`.p12`/`.mobileprovision`) versionado no Git.
