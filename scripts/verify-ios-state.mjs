#!/usr/bin/env node
// Verdade de estado iOS (83 · Ceci): confere consistência entre projeto
// Xcode, Capacitor, Fastlane e workflows sem precisar de macOS/credencial.
// Falha (exit 1) em divergência real, inclusive drift de plugin SPM:
// plugin Capacitor instalado fora do Package.swift não entra no build iOS,
// então avisar e passar escondia ausência silenciosa (ex.: speech).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.env.IOS_STATE_ROOT
  ? path.resolve(process.env.IOS_STATE_ROOT)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf-8');
const errors = [];
const warnings = [];
const check = (cond, msg) => { if (!cond) errors.push(msg); };

const BUNDLE_ID = 'br.com.birthhub360.prospector';
const LEGACY_ID = 'com.birthhub360.mobile';

for (const rel of [
  'capacitor.config.ts',
  'ios/App/App.xcodeproj/project.pbxproj',
  'ios/fastlane/Fastfile',
  'ios/fastlane/Appfile',
  'ios/fastlane/Matchfile',
]) {
  const content = read(rel);
  check(content.includes(BUNDLE_ID), `${rel}: bundle ID ${BUNDLE_ID} ausente`);
  check(!content.includes(LEGACY_ID), `${rel}: bundle ID legado ${LEGACY_ID} presente`);
}

const infoPlist = read('ios/App/App/Info.plist');
for (const key of ['NSCameraUsageDescription', 'NSMicrophoneUsageDescription', 'NSSpeechRecognitionUsageDescription']) {
  check(infoPlist.includes(key), `Info.plist: ${key} ausente`);
}
check(!infoPlist.includes('<string>armv7</string>'), 'Info.plist: armv7 obsoleto presente');

check(/<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/.test(infoPlist), 'Info.plist: ITSAppUsesNonExemptEncryption=false ausente');
check(infoPlist.includes('NSAppTransportSecurity'), 'Info.plist: NSAppTransportSecurity ausente');
check(!/<key>NSAllowsArbitraryLoads<\/key>\s*<true\/>/.test(infoPlist), 'Info.plist: ATS aberto (NSAllowsArbitraryLoads=true)');

const exportOptions = read('ios/ExportOptions.plist');
check(exportOptions.includes('app-store-connect'), 'ExportOptions.plist: method app-store-connect ausente');
check(!exportOptions.includes('<key>teamID</key>'), 'ExportOptions.plist: teamID não deve ficar no repo');

const privacy = read('ios/App/App/PrivacyInfo.xcprivacy');
check(privacy.includes('NSPrivacyTracking'), 'PrivacyInfo.xcprivacy: NSPrivacyTracking ausente');
const entitlements = read('ios/App/App/App.entitlements');
check(!entitlements.includes('aps-environment'), 'App.entitlements: aps-environment sem profile correspondente');


// Assets obrigatórios para submissão: ícone 1024 sem canal alpha (a App
// Store rejeita alpha no ícone de marketing) e storyboards referenciados.
const iconPath = 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png';
check(existsSync(path.join(root, iconPath)), 'AppIcon 1024 ausente');
if (existsSync(path.join(root, iconPath))) {
  const ihdr = readFileSync(path.join(root, iconPath)).subarray(0, 33);
  const width = ihdr.readUInt32BE(16);
  const height = ihdr.readUInt32BE(20);
  const colorType = ihdr[25];
  check(width === 1024 && height === 1024, `AppIcon deve ser 1024x1024 (atual ${width}x${height})`);
  check(colorType !== 6 && colorType !== 4, 'AppIcon com canal alpha (rejeitado pela App Store)');
}
for (const storyboard of ['LaunchScreen', 'Main']) {
  check(
    existsSync(path.join(root, `ios/App/App/Base.lproj/${storyboard}.storyboard`)),
    `${storyboard}.storyboard ausente`,
  );
}
check(infoPlist.includes('<string>birthhub360</string>'), 'Info.plist: esquema deep link birthhub360 ausente');

const pbxproj = read('ios/App/App.xcodeproj/project.pbxproj');
check(pbxproj.includes('PrivacyInfo.xcprivacy in Resources'), 'pbxproj: PrivacyInfo não referenciado');
check(pbxproj.includes('CODE_SIGN_ENTITLEMENTS = App/App.entitlements'), 'pbxproj: entitlements não ligados');
check(existsSync(path.join(root, 'ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme')), 'scheme compartilhado App.xcscheme ausente');

const fastfile = read('ios/fastlane/Fastfile');
check(!fastfile.includes('App.xcworkspace'), 'Fastfile: workspace inexistente referenciado');
check(!fastfile.includes('force: true'), 'Fastfile: renovação forçada de certificados');
check(fastfile.includes('lane :checks'), 'Fastfile: lane checks somente leitura ausente');
check(fastfile.includes('app_store_connect_api_key'), 'Fastfile: API key App Store Connect via ambiente ausente');
check(fastfile.includes('CODE_SIGN_STYLE=Manual'), 'Fastfile: assinatura manual do Match ausente');
for (const guard of ['CONFIRM_IOS_PUBLISH', 'ALLOW_MATCH_WRITE']) {
  check(fastfile.includes(guard), `Fastfile: trava ${guard} ausente`);
}

const buildWorkflow = read('.github/workflows/ios-build.yml');
check(buildWorkflow.includes('unsigned'), 'ios-build.yml: archive sem assinatura não rotulado');
check(buildWorkflow.includes('pull_request:'), 'ios-build.yml: PR iOS sem compilação macOS');
check(buildWorkflow.includes('compile-only.invalid'), 'ios-build.yml: fallback compile-only de PR ausente');
check(buildWorkflow.includes('xcresult'), 'ios-build.yml: result bundle de falha ausente');
check(buildWorkflow.includes('CAPACITOR_SERVER_URL'), 'ios-build.yml: CAPACITOR_SERVER_URL não validada');

const releaseWorkflow = read('.github/workflows/ios-release.yml');
check(releaseWorkflow.includes('workflow_dispatch'), 'ios-release.yml: deve ser manual');
check(releaseWorkflow.includes('environment: ios-release'), 'ios-release.yml: environment protegido ausente');
check(!/^\s*push:/m.test(releaseWorkflow), 'ios-release.yml: trigger push proibido');
check(!releaseWorkflow.includes('pull_request'), 'ios-release.yml: trigger pull_request proibido');

const gitignore = read('ios/.gitignore');
for (const pattern of ['*.p12', '*.mobileprovision', 'AuthKey_*.p8', '*.ipa']) {
  check(gitignore.includes(pattern), `ios/.gitignore: ${pattern} ausente`);
}

try {
  const tracked = execFileSync('git', ['-C', root, 'ls-files', 'ios'], { encoding: 'utf-8' });
  const leaked = tracked.split('\n').filter((f) => /\.(p12|mobileprovision|cer|ipa)$/.test(f) || /AuthKey_.*\.p8$/.test(f));
  check(leaked.length === 0, `artefatos de assinatura rastreados: ${leaked.join(', ')}`);
} catch {
  warnings.push('git ls-files indisponível; checagem de segredos rastreados pulada');
}

// Plugins Capacitor instalados x projeto SPM commitado (drift).
const pkg = JSON.parse(read('package.json'));
const spm = read('ios/App/CapApp-SPM/Package.swift');
const pluginName = (dep) => dep.replace('@capacitor/', '').replace('@capacitor-community/', '');
for (const dep of Object.keys(pkg.dependencies ?? {})) {
  if (!dep.startsWith('@capacitor/') && !dep.startsWith('@capacitor-community/')) continue;
  if (['@capacitor/core', '@capacitor/cli', '@capacitor/ios', '@capacitor/android'].includes(dep)) continue;
  if (!spm.toLowerCase().includes(pluginName(dep).replaceAll('-', '').toLowerCase()) &&
      !spm.includes(dep.split('/')[1])) {
    errors.push(`plugin ${dep} fora do CapApp-SPM/Package.swift (drift SPM: rode cap sync ou remova a dependência)`);
  }
}

for (const w of warnings) console.log(`AVISO: ${w}`);
if (errors.length > 0) {
  for (const e of errors) console.error(`ERRO: ${e}`);
  process.exit(1);
}
console.log(`verify-ios-state: OK (${warnings.length} aviso(s))`);
