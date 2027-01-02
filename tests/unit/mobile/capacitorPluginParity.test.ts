import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// FIX-CAPACITOR-2-20261215 — verdade de estado de plugins/permissões nativas.
// Se um plugin for adicionado/removido ou uma permissão mudar sem atualizar as
// duas plataformas (e este contrato), o teste falha em vez de o drift passar
// silencioso até um build de loja.

const root = join(__dirname, '..', '..', '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

describe('paridade de plugins Capacitor Android × iOS', () => {
  const pkg = JSON.parse(read('package.json')) as {
    dependencies: Record<string, string>;
  };
  const androidGradle = read('android/app/capacitor.build.gradle');
  const iosPackage = read('ios/App/CapApp-SPM/Package.swift');

  it('plugins oficiais instalados estão registrados nas duas plataformas', () => {
    const official = Object.keys(pkg.dependencies).filter((name) =>
      name.startsWith('@capacitor/'),
    );
    // core/cli/android/ios são a base, não plugins registráveis.
    const plugins = official.filter(
      (name) => !['@capacitor/core', '@capacitor/cli', '@capacitor/android', '@capacitor/ios'].includes(name),
    );
    expect(plugins.sort()).toEqual([
      '@capacitor/filesystem',
      '@capacitor/push-notifications',
      '@capacitor/share',
      '@capacitor/splash-screen',
      '@capacitor/status-bar',
    ]);
    for (const plugin of plugins) {
      const short = plugin.replace('@capacitor/', '');
      expect(androidGradle, `Android sem ${plugin}`).toContain(`capacitor-${short}`);
      const pascal = short
        .split('-')
        .map((part) => part[0].toUpperCase() + part.slice(1))
        .join('');
      expect(iosPackage, `iOS sem ${plugin}`).toContain(`Capacitor${pascal}`);
    }
  });

  it('speech-recognition é exceção documentada: Android sim, iOS não (sem SPM)', () => {
    expect(pkg.dependencies['@capacitor-community/speech-recognition']).toBeTruthy();
    expect(androidGradle).toContain('capacitor-community-speech-recognition');
    // Se um dia o plugin ganhar Package.swift e entrar no iOS, este assert
    // obriga atualizar o contrato e remover o gate de indisponibilidade.
    expect(iosPackage).not.toContain('SpeechRecognition');
  });
});

describe('permissões nativas declaradas', () => {
  it('Android declara só permissões com uso funcional conhecido', () => {
    const manifest = read('android/app/src/main/AndroidManifest.xml');
    const permissions = [...manifest.matchAll(/uses-permission android:name="([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(permissions.sort()).toEqual([
      'android.permission.CAMERA',
      'android.permission.INTERNET',
      'android.permission.MODIFY_AUDIO_SETTINGS',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.RECORD_AUDIO',
    ]);
    // Sem localização/push declarados sem uso: se entrarem, entram com código.
    expect(permissions).not.toContain('android.permission.ACCESS_FINE_LOCATION');
    expect(manifest).toContain('android:allowBackup="false"');
    expect(manifest).not.toMatch(/<application[^>]*usesCleartextTraffic="true"/);
  });

  it('iOS declara usage descriptions de câmera, microfone e fala', () => {
    const plist = read('ios/App/App/Info.plist');
    for (const key of [
      'NSCameraUsageDescription',
      'NSMicrophoneUsageDescription',
      'NSSpeechRecognitionUsageDescription',
    ]) {
      expect(plist, `Info.plist sem ${key}`).toContain(`<key>${key}</key>`);
    }
    expect(plist).not.toContain('<key>NSLocationWhenInUseUsageDescription</key>');
  });

  it('FileProvider Android expõe só cache/exports', () => {
    const filePaths = read('android/app/src/main/res/xml/file_paths.xml');
    expect(filePaths).toContain('<cache-path name="exports" path="exports/" />');
    expect(filePaths).not.toContain('<external-path');
  });

  it('offline.html empacotada tem retry manual e automático ao voltar online', () => {
    const offline = read('public/offline.html');
    expect(offline).toContain('id="retry"');
    expect(offline).toContain("addEventListener('online', retry)");
    expect(offline).toContain('safe-area-inset-top');
    // Sem recurso externo: a tela de erro precisa funcionar sem rede.
    expect(offline).not.toMatch(/src="https?:|href="https?:/);
  });
});
