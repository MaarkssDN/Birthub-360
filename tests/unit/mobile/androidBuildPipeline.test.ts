import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (relative: string) => readFileSync(path.join(process.cwd(), relative), 'utf-8');

describe('[82 · Davi] Build/pipeline Android — verdade de estado e signing sem segredo', () => {
  it('não versiona keystore nem google-services.json (gitignore ativo, não comentado)', () => {
    const gitignore = read('android/.gitignore');
    expect(gitignore).toMatch(/^\*\.jks$/m);
    expect(gitignore).toMatch(/^\*\.keystore$/m);
    expect(gitignore).toMatch(/^app\/google-services\.json$/m);
    expect(gitignore).not.toContain('#*.jks');
  });

  it('signing de release é fail-closed para configuração parcial e só lê do ambiente', () => {
    const gradle = read('android/app/build.gradle');
    expect(gradle).toContain('Assinatura Android incompleta');
    expect(gradle).toContain('ANDROID_KEYSTORE_PATH');
    expect(gradle).not.toMatch(/storePassword\s+["']/);
    expect(gradle).not.toMatch(/keyPassword\s+["']/);
  });

  it('versão é injetável pelo pipeline com validação, sem default silencioso inválido', () => {
    const gradle = read('android/app/build.gradle');
    expect(gradle).toContain('ANDROID_VERSION_CODE');
    expect(gradle).toContain('ANDROID_VERSION_NAME');
    expect(gradle).toContain('deve ser inteiro positivo');
  });

  it('google-services.json inválido não é mascarado como ausente', () => {
    const gradle = read('android/app/build.gradle');
    expect(gradle).toContain('servicesJSON.isFile()');
    expect(gradle).not.toContain('catch(Exception e)');
  });

  it('FileProvider não expõe a raiz externa/cache', () => {
    const filePaths = read('android/app/src/main/res/xml/file_paths.xml');
    expect(filePaths).not.toContain('path="."');
    expect(filePaths).not.toContain('external-path');
  });

  it('scheme custom e cores do tema batem com o app real', () => {
    expect(read('android/app/src/main/res/values/strings.xml')).toContain(
      '<string name="custom_url_scheme">birthhub360</string>',
    );
    const colors = read('android/app/src/main/res/values/colors.xml');
    expect(colors).toContain('name="colorPrimary"');
    expect(colors).toContain('name="colorPrimaryDark"');
    expect(colors).toContain('name="colorAccent"');
  });

  it('Fastlane de release exige signing/Play key via ambiente e não chama Crashlytics ausente', () => {
    const fastfile = read('android/fastlane/Fastfile');
    expect(fastfile).toContain('require_release_signing!');
    expect(fastfile).toContain('GOOGLE_PLAY_JSON_KEY_PATH');
    expect(fastfile).not.toMatch(/^\s*crashlytics\s*$/m);
  });

  it('CI compila Android em PR (lint + unit + assembleDebug), não só em dispatch', () => {
    const workflow = read('.github/workflows/android-build.yml');
    expect(workflow).toContain('lintDebug testDebugUnitTest assembleDebug');
    expect(workflow).not.toContain("if: github.event_name == 'workflow_dispatch'\n    needs: gate");
  });
});

describe('[82 · Davi] Android 2ª frente — wrapper, release guard e rede', () => {
  it('wrapper Gradle tem checksum SHA-256 pinado da distribuição 8.14.3-all', () => {
    const wrapper = read('android/gradle/wrapper/gradle-wrapper.properties');
    expect(wrapper).toContain('gradle-8.14.3-all.zip');
    expect(wrapper).toContain(
      'distributionSha256Sum=ed1a8d686605fd7c23bdf62c7fc7add1c5b23b2bbc3721e661934ef4a4911d7c',
    );
  });

  it('release sem assinatura exige opt-in explícito de validação não publicável', () => {
    const gradle = read('android/app/build.gradle');
    expect(gradle).toContain('ANDROID_ALLOW_UNSIGNED_RELEASE');
    expect(gradle).toContain('Release Android sem assinatura bloqueado');
    expect(gradle).toContain('ANDROID_VERSION_NAME fora do padrão');
  });

  it('cleartext é proibido em release e só liberado no overlay debug', () => {
    const main = read('android/app/src/main/res/xml/network_security_config.xml');
    const debug = read('android/app/src/debug/res/xml/network_security_config.xml');
    expect(main).toContain('cleartextTrafficPermitted="false"');
    expect(debug).toContain('cleartextTrafficPermitted="true"');
    expect(read('android/app/src/main/AndroidManifest.xml')).toContain(
      'android:networkSecurityConfig="@xml/network_security_config"',
    );
  });
});

describe('[82 · Davi] Android 3ª frente — clone fresco sincroniza', () => {
  it('diretório de assets existe no repo (.gitkeep) para o cap sync não falhar com ENOENT', () => {
    const gitkeep = read('android/app/src/main/assets/.gitkeep');
    expect(gitkeep).toContain('cap sync android');
    const gitignore = read('android/.gitignore');
    expect(gitignore).toContain('app/src/main/assets/public');
    expect(gitignore).toContain('app/src/main/assets/capacitor.config.json');
  });
});

describe('[82 · Davi] Android 6ª frente — deep link sem vazar URI e cleartext explícito', () => {
  it('MainActivity não loga nem exibe a URI integral do deep link', () => {
    const main = read(
      'android/app/src/main/java/br/com/birthhub360/prospector/MainActivity.java',
    );
    expect(main).not.toContain('Log.w(TAG, "Deep link com formato não reconhecido: " + data)');
    expect(main).not.toContain('showInvalidDeepLinkDialog(data.toString())');
    expect(read('android/app/src/main/res/values/strings.xml')).not.toContain('%1$s');
  });

  it('cleartext é false explícito em release e true só no overlay debug com tools:replace', () => {
    expect(read('android/app/src/main/AndroidManifest.xml')).toContain(
      'android:usesCleartextTraffic="false"',
    );
    const debug = read('android/app/src/debug/AndroidManifest.xml');
    expect(debug).toContain('android:usesCleartextTraffic="true"');
    expect(debug).toContain('tools:replace="android:usesCleartextTraffic"');
  });

  it('CI Android usa cache Gradle e teste nativo valida VALID_TABS (não boilerplate 2+2)', () => {
    expect(read('.github/workflows/android-build.yml')).toContain("cache: 'gradle'");
    const unit = read(
      'android/app/src/test/java/br/com/birthhub360/prospector/ExampleUnitTest.java',
    );
    expect(unit).toContain('MainActivity.VALID_TABS');
    expect(unit).not.toContain('2 + 2');
  });
});

describe('[82 · Davi] Android lote 36 — Java 21 explícito e clean sem API depreciada', () => {
  it('app declara compileOptions Java 21 alinhado ao Capacitor/CI JDK 21', () => {
    const gradle = read('android/app/build.gradle');
    expect(gradle).toContain('sourceCompatibility JavaVersion.VERSION_21');
    expect(gradle).toContain('targetCompatibility JavaVersion.VERSION_21');
  });

  it('task clean usa layout.buildDirectory, sem rootProject.buildDir depreciado', () => {
    const root = read('android/build.gradle');
    expect(root).toContain("tasks.register('clean', Delete)");
    expect(root).toContain('rootProject.layout.buildDirectory');
    expect(root).not.toContain('rootProject.buildDir');
  });

  it('gradle.properties fixa encoding UTF-8 do daemon', () => {
    expect(read('android/gradle.properties')).toContain('-Dfile.encoding=UTF-8');
  });
});

describe('[82 · Davi] Android lote 41 — adjustResize, repos centralizados e Appfile', () => {
  it('MainActivity usa windowSoftInputMode adjustResize (teclado não cobre a WebView)', () => {
    expect(read('android/app/src/main/AndroidManifest.xml')).toContain(
      'android:windowSoftInputMode="adjustResize"',
    );
  });

  it('repositórios de dependências centralizados no settings.gradle (PREFER_SETTINGS)', () => {
    const settings = read('android/settings.gradle');
    expect(settings).toContain('dependencyResolutionManagement');
    expect(settings).toContain('RepositoriesMode.PREFER_SETTINGS');
    expect(read('android/build.gradle')).not.toContain('allprojects');
  });

  it('Fastlane Appfile fixa package_name e chave Play só via ambiente', () => {
    const appfile = read('android/fastlane/Appfile');
    expect(appfile).toContain('package_name("br.com.birthhub360.prospector")');
    expect(appfile).toContain('ENV["GOOGLE_PLAY_JSON_KEY_PATH"]');
  });
});

describe('[82 · Davi] Android reposição 13:17 — CI dispara no contrato e não pendura', () => {
  it('paths do PR incluem testes mobile e navigationBus (contrato deep link)', () => {
    const wf = read('.github/workflows/android-build.yml');
    expect(wf).toContain("'tests/unit/mobile/**'");
    expect(wf).toContain("'src/lib/navigationBus.ts'");
  });

  it('job gate tem timeout e upload de APK falha sem arquivo, com retenção curta', () => {
    const wf = read('.github/workflows/android-build.yml');
    expect(wf).toContain('if-no-files-found: error');
    expect(wf).toContain('retention-days: 14');
    expect(wf.match(/timeout-minutes: 30/g)?.length).toBe(2);
  });
});

describe('[82 · Davi] FIX-ANDROID-9 — splash com tema pós-launch e resConfigs', () => {
  it('tema de launch declara postSplashScreenTheme (não vaza SplashScreen)', () => {
    expect(read('android/app/src/main/res/values/styles.xml')).toContain(
      '<item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>',
    );
  });

  it('AppTheme é DayNight, consistente com NoActionBar (dark mode)', () => {
    const styles = read('android/app/src/main/res/values/styles.xml');
    expect(styles).toContain('Theme.AppCompat.DayNight.DarkActionBar');
    expect(styles).not.toContain('Theme.AppCompat.Light.DarkActionBar');
  });

  it('defaultConfig limita resConfigs a pt/en', () => {
    expect(read('android/app/build.gradle')).toContain('resConfigs "pt", "en"');
  });
});

describe('[82 · Davi] Android reposição 15:47 — buildFeatures mortos off e lint de dependências', () => {
  it('buildFeatures aidl/renderScript/shaders/buildConfig desligados explicitamente', () => {
    const gradle = read('android/app/build.gradle');
    for (const feature of ['aidl', 'renderScript', 'shaders', 'buildConfig']) {
      expect(gradle).toContain(`${feature} = false`);
    }
  });

  it('lint verifica dependências (checkDependencies) além do app', () => {
    expect(read('android/app/build.gradle')).toContain('checkDependencies = true');
  });
});
