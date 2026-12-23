import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  CRM360_PARITY_ENDPOINT_MAP,
  MobileCrm360ParityClient,
  resolveCrm360EndpointPath,
} from '../../../src/mobile/index.js';
import { evaluateIosSigningCertificateHealth } from '../../../src/mobile/ios/certRenewal.js';
import { MobileDeepLinkRouter } from '../../../src/mobile/deeplinks/handler.js';
import { reconcileOfflineFieldLevelMerge } from '../../../src/mobile/offline/sync.js';

describe('[Squad 80 · Mobile & Multiplataforma] Onda 3 — Navi (80), Ceci (83), Pia (84), Bóris (85)', () => {
  describe('[80 · Navi] Paridade de endpoints do CRM360 entre Web e Mobile', () => {
    it('expõe somente as rotas reais do CRM360 (/api/crm) e roteia com tenantId e parâmetros codificados', async () => {
      // Fonte da verdade: crm360Routes montado em /api/crm (bootstrap/routes.ts).
      // Capacidades sem rota real (timeline, health-score, inbox) não são paridade.
      expect(CRM360_PARITY_ENDPOINT_MAP).toEqual({
        overview: '/api/crm/overview',
        pipelines: '/api/crm/pipelines',
        board: '/api/crm/board',
        deals: '/api/crm/deals',
        dealItems: '/api/crm/deals/:leadId/items',
        products: '/api/crm/products',
        documents: '/api/crm/documents',
      });

      expect(resolveCrm360EndpointPath('dealItems', { leadId: 'lead/42' })).toBe(
        '/api/crm/deals/lead%2F42/items',
      );

      const requestSpy = vi.fn().mockResolvedValue({ items: [] });
      const client = new MobileCrm360ParityClient({ request: requestSpy });

      await client.fetchDealItems({ tenantId: 'tenant-m1', leadId: 'lead-42' });

      expect(requestSpy).toHaveBeenCalledWith({
        method: 'GET',
        path: '/api/crm/deals/lead-42/items',
        tenantId: 'tenant-m1',
      });
    });
  });

  describe('[83 · Ceci] Automação de renovação de certificados e perfis iOS via Fastlane Match', () => {
    const bundleId = 'br.com.birthhub360.prospector';
    const now = new Date('2026-11-20T12:00:00Z');
    const evaluate = (expiresAt: Date) =>
      evaluateIosSigningCertificateHealth(
        { profileName: 'BirthHub360 AppStore', bundleId, expiresAt },
        now,
      );

    it('Fastfile usa o bundle ID real, sem workspace inexistente nem renovação forçada', () => {
      const fastfile = readFileSync(path.join(process.cwd(), 'ios/fastlane/Fastfile'), 'utf-8');
      expect(fastfile).toContain('lane :sync_certificates');
      expect(fastfile).toContain('lane :renew_certificates');
      expect(fastfile).toContain(bundleId);
      expect(fastfile).not.toContain('com.birthhub360.mobile');
      expect(fastfile).not.toContain('App.xcworkspace');
      expect(fastfile).not.toContain('force: true');
      expect(fastfile).toContain('CONFIRM_IOS_PUBLISH');
      expect(fastfile).toContain('ALLOW_MATCH_WRITE');
    });

    it('aciona renew_certificates na fronteira de 14 dias e quando expirado', () => {
      expect(evaluate(new Date('2026-12-04T12:00:00Z')).status).toBe('RENEWAL_REQUIRED');
      expect(evaluate(new Date('2026-12-04T12:00:00Z')).fastlaneCommand).toBe(
        'bundle exec fastlane ios renew_certificates',
      );
      expect(evaluate(new Date('2026-11-19T12:00:00Z')).status).toBe('EXPIRED');
      expect(evaluate(new Date('2026-12-05T12:00:00Z')).status).toBe('VALID');
      expect(evaluate(new Date('2026-12-05T12:00:00Z')).fastlaneCommand).toBeNull();
    });

    it('data inválida é INVALID (fail-closed), nunca VALID', () => {
      const invalid = evaluate(new Date('not-a-date'));
      expect(invalid.status).toBe('INVALID');
      expect(invalid.fastlaneCommand).toBeNull();
      expect(Number.isNaN(invalid.daysRemaining)).toBe(true);
    });

    it('artefatos de assinatura estão no .gitignore do iOS e speech tem usage description', () => {
      const gitignore = readFileSync(path.join(process.cwd(), 'ios/.gitignore'), 'utf-8');
      for (const pattern of ['*.p12', '*.mobileprovision', 'AuthKey_*.p8', '*.ipa']) {
        expect(gitignore).toContain(pattern);
      }
      const infoPlist = readFileSync(
        path.join(process.cwd(), 'ios/App/App/Info.plist'),
        'utf-8',
      );
      expect(infoPlist).toContain('NSSpeechRecognitionUsageDescription');
      expect(infoPlist).not.toContain('<string>armv7</string>');
    });

    it('projeto referencia PrivacyInfo e entitlements; exportação é manual sem team no repo', () => {
      const pbxproj = readFileSync(
        path.join(process.cwd(), 'ios/App/App.xcodeproj/project.pbxproj'),
        'utf-8',
      );
      expect(pbxproj).toContain('PrivacyInfo.xcprivacy in Resources');
      expect(pbxproj).toContain('CODE_SIGN_ENTITLEMENTS = App/App.entitlements');
      const privacy = readFileSync(
        path.join(process.cwd(), 'ios/App/App/PrivacyInfo.xcprivacy'),
        'utf-8',
      );
      expect(privacy).toContain('NSPrivacyTracking');
      const exportOptions = readFileSync(
        path.join(process.cwd(), 'ios/ExportOptions.plist'),
        'utf-8',
      );
      expect(exportOptions).toContain('app-store-connect');
      expect(exportOptions).not.toContain('<key>teamID</key>');
    });

    it('workflow de release é manual, protegido e falha fechado sem secrets', () => {
      const workflow = readFileSync(
        path.join(process.cwd(), '.github/workflows/ios-release.yml'),
        'utf-8',
      );
      expect(workflow).toContain('workflow_dispatch');
      expect(workflow).toContain('environment: ios-release');
      expect(workflow).toContain('secrets.MATCH_PASSWORD');
      expect(workflow).not.toContain('pull_request');
      expect(workflow).not.toContain('push:');
    });

    it('verify-ios-state reprova drift SPM real e Fastlane assina manual com profile do Match', () => {
      // Fail-closed: speech-recognition instalado fora do Package.swift
      // reprova até cap sync/decisão D2; não é mais aviso com exit 0.
      let stderr = '';
      try {
        execFileSync(process.execPath, [path.join(process.cwd(), 'scripts/verify-ios-state.mjs')], {
          encoding: 'utf-8',
        });
      } catch (error) {
        stderr = String((error as { stderr?: string }).stderr ?? '');
      }
      expect(stderr).toContain('drift SPM');
      const fastfile = readFileSync(path.join(process.cwd(), 'ios/fastlane/Fastfile'), 'utf-8');
      expect(fastfile).toContain('CODE_SIGN_STYLE=Manual');
      expect(fastfile).toContain('match AppStore');
      const buildWorkflow = readFileSync(
        path.join(process.cwd(), '.github/workflows/ios-build.yml'),
        'utf-8',
      );
      expect(buildWorkflow).toContain('verify-ios-state.mjs');
      expect(buildWorkflow).toContain('generic/platform=iOS Simulator');
    });

    it('ATS fechado, API key via ambiente e checksum do archive', () => {
      const infoPlist = readFileSync(
        path.join(process.cwd(), 'ios/App/App/Info.plist'),
        'utf-8',
      );
      expect(infoPlist).toContain('NSAppTransportSecurity');
      expect(infoPlist).not.toMatch(/NSAllowsArbitraryLoads<\/key>\s*<true\/>/);
      const fastfile = readFileSync(path.join(process.cwd(), 'ios/fastlane/Fastfile'), 'utf-8');
      expect(fastfile).toContain('app_store_connect_api_key');
      expect(fastfile).toContain('APP_STORE_CONNECT_API_KEY_CONTENT');
      const buildWorkflow = readFileSync(
        path.join(process.cwd(), '.github/workflows/ios-build.yml'),
        'utf-8',
      );
      expect(buildWorkflow).toContain('shasum -a 256');
      expect(buildWorkflow).toContain('drift');
    });

    it('lane checks somente leitura e evidência de falha no CI', () => {
      const fastfile = readFileSync(path.join(process.cwd(), 'ios/fastlane/Fastfile'), 'utf-8');
      expect(fastfile).toContain('lane :checks');
      expect(fastfile).toContain('nenhuma publicação executada');
      const buildWorkflow = readFileSync(
        path.join(process.cwd(), '.github/workflows/ios-build.yml'),
        'utf-8',
      );
      expect(buildWorkflow).toContain('xcresult');
      expect(buildWorkflow).toContain('GITHUB_STEP_SUMMARY');
      const releaseWorkflow = readFileSync(
        path.join(process.cwd(), '.github/workflows/ios-release.yml'),
        'utf-8',
      );
      expect(releaseWorkflow).toContain('report.xml');
    });

    it('export compliance declarado e verificador reprova bundle divergente', () => {
      const infoPlist = readFileSync(
        path.join(process.cwd(), 'ios/App/App/Info.plist'),
        'utf-8',
      );
      expect(infoPlist).toMatch(/ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/);
      const fixture = mkdtempSync(path.join(tmpdir(), 'ios-state-'));
      const needed = [
        'capacitor.config.ts',
        'package.json',
        '.github/workflows/ios-build.yml',
        '.github/workflows/ios-release.yml',
        'ios/.gitignore',
        'ios/ExportOptions.plist',
        'ios/fastlane/Fastfile',
        'ios/fastlane/Appfile',
        'ios/fastlane/Matchfile',
        'ios/App/App.xcodeproj/project.pbxproj',
        'ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme',
        'ios/App/App/Info.plist',
        'ios/App/App/PrivacyInfo.xcprivacy',
        'ios/App/App/App.entitlements',
        'ios/App/CapApp-SPM/Package.swift',
        'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png',
        'ios/App/App/Base.lproj/LaunchScreen.storyboard',
        'ios/App/App/Base.lproj/Main.storyboard',
      ];
      for (const rel of needed) {
        cpSync(path.join(process.cwd(), rel), path.join(fixture, rel), { recursive: true });
      }
      const fastfilePath = path.join(fixture, 'ios/fastlane/Fastfile');
      writeFileSync(
        fastfilePath,
        readFileSync(fastfilePath, 'utf-8').replaceAll(
          'br.com.birthhub360.prospector',
          'com.exemplo.divergente',
        ),
      );
      let failed = false;
      try {
        execFileSync(process.execPath, [path.join(process.cwd(), 'scripts/verify-ios-state.mjs')], {
          encoding: 'utf-8',
          env: { ...process.env, IOS_STATE_ROOT: fixture },
        });
      } catch (error) {
        failed = true;
        expect(String((error as { stderr?: string }).stderr ?? '')).toContain('bundle ID');
      }
      expect(failed).toBe(true);
    });

    it('verificador reprova drift SPM (plugin fora do Package.swift) e aprova sem drift', () => {
      const fixture = mkdtempSync(path.join(tmpdir(), 'ios-state-spm-'));
      const needed = [
        'capacitor.config.ts',
        'package.json',
        '.github/workflows/ios-build.yml',
        '.github/workflows/ios-release.yml',
        'ios/.gitignore',
        'ios/ExportOptions.plist',
        'ios/fastlane/Fastfile',
        'ios/fastlane/Appfile',
        'ios/fastlane/Matchfile',
        'ios/App/App.xcodeproj/project.pbxproj',
        'ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme',
        'ios/App/App/Info.plist',
        'ios/App/App/PrivacyInfo.xcprivacy',
        'ios/App/App/App.entitlements',
        'ios/App/CapApp-SPM/Package.swift',
        'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png',
        'ios/App/App/Base.lproj/LaunchScreen.storyboard',
        'ios/App/App/Base.lproj/Main.storyboard',
      ];
      for (const rel of needed) {
        cpSync(path.join(process.cwd(), rel), path.join(fixture, rel), { recursive: true });
      }
      const run = () =>
        execFileSync(process.execPath, [path.join(process.cwd(), 'scripts/verify-ios-state.mjs')], {
          encoding: 'utf-8',
          env: { ...process.env, IOS_STATE_ROOT: fixture },
        });
      // Estado real do repo: speech-recognition instalado e fora do SPM.
      let stderr = '';
      try {
        run();
      } catch (error) {
        stderr = String((error as { stderr?: string }).stderr ?? '');
      }
      expect(stderr).toContain('@capacitor-community/speech-recognition');
      expect(stderr).toContain('drift SPM');
      // Sem a dependência divergente, o mesmo fixture aprova.
      const pkgPath = path.join(fixture, 'package.json');
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as {
        dependencies?: Record<string, string>;
      };
      delete pkg.dependencies?.['@capacitor-community/speech-recognition'];
      writeFileSync(pkgPath, JSON.stringify(pkg));
      expect(run()).toContain('verify-ios-state: OK');
    });

    it('ícone 1024 sem alpha e deep link declarados', () => {
      const icon = readFileSync(
        path.join(
          process.cwd(),
          'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png',
        ),
      );
      expect(icon.readUInt32BE(16)).toBe(1024);
      expect(icon.readUInt32BE(20)).toBe(1024);
      expect([4, 6]).not.toContain(icon[25]);
      const infoPlist = readFileSync(
        path.join(process.cwd(), 'ios/App/App/Info.plist'),
        'utf-8',
      );
      expect(infoPlist).toContain('<string>birthhub360</string>');
    });

    it('certificado de outro bundle é INVALID e deep link preserva query', () => {
      const wrongBundle = evaluateIosSigningCertificateHealth(
        {
          profileName: 'Outro App',
          bundleId: 'com.exemplo.outro',
          expiresAt: new Date('2027-12-31T00:00:00Z'),
        },
        new Date('2026-12-16T00:00:00Z'),
      );
      expect(wrongBundle.status).toBe('INVALID');
      expect(wrongBundle.fastlaneCommand).toBeNull();
      const sceneDelegate = readFileSync(
        path.join(process.cwd(), 'ios/App/App/SceneDelegate.swift'),
        'utf-8',
      );
      expect(sceneDelegate).toContain('percentEncodedQuery');
      expect(sceneDelegate).toContain('percentEncodedFragment');
    });

    it('PR iOS compila no macOS e disparo manual segue fail-closed', () => {
      const buildWorkflow = readFileSync(
        path.join(process.cwd(), '.github/workflows/ios-build.yml'),
        'utf-8',
      );
      expect(buildWorkflow).toContain('pull_request:');
      expect(buildWorkflow).toContain("'ios/**'");
      expect(buildWorkflow).toContain('compile-only.invalid');
      expect(buildWorkflow).toContain('build iOS de produção abortado');
    });
  });

  describe('[84 · Pia] Roteamento de deep links nativos preservando a tela alvo após autenticação', () => {
    it('redireciona usuário deslogado para /login guardando o destino e restaura a entidade exata após o login', () => {
      const router = new MobileDeepLinkRouter();

      // Contrato unificado (Agente 84, DEM-20261123-001): scheme real `birthhub360://<tab>`
      // espelha os VALID_TABS nativos; sub-rotas profundas chegam via App Link https.
      const unauth = router.handleIncomingDeepLink(
        'https://app.birthhub360.com.br/app/crm/leads/lead-889?tab=timeline',
        false,
      );
      expect(unauth.redirectToLogin).toBe(true);
      expect(unauth.targetInternalRoute).toBe('/login');
      expect(unauth.preservedTargetAfterLogin).toBe('/app/crm/leads/lead-889?tab=timeline');

      // Após concluir login, consome o destino preservado
      const postLoginRoute = router.consumePostLoginTarget();
      expect(postLoginRoute).toBe('/app/crm/leads/lead-889?tab=timeline');
    });
  });

  describe('[85 · Bóris] Resolução de conflitos offline-first em nível de campo (field-level merge)', () => {
    it('preserva anotações feitas offline no celular enquanto mescla alteração de estágio feita na web no mesmo lead', () => {
      const base = {
        id: 'lead-1',
        tenantId: 'tenant-1',
        fields: {
          stageId: 'qualificacao',
          notes: 'Nota inicial',
          phone: '+5511999990000',
        },
        fieldTimestamps: { stageId: 1000, notes: 1000, phone: 1000 },
      };

      // Vendedor em campo (offline) editou `notes` no t=2000
      const local = {
        id: 'lead-1',
        tenantId: 'tenant-1',
        fields: {
          stageId: 'qualificacao',
          notes: 'Visita presencial realizada: cliente pediu proposta para 50 licenças',
          phone: '+5511999990000',
        },
        fieldTimestamps: { stageId: 1000, notes: 2000, phone: 1000 },
      };

      // Gestor na web (online) moveu `stageId` para `proposta` no t=2500
      const remote = {
        id: 'lead-1',
        tenantId: 'tenant-1',
        fields: {
          stageId: 'proposta',
          notes: 'Nota inicial',
          phone: '+5511999990000',
        },
        fieldTimestamps: { stageId: 2500, notes: 1000, phone: 1000 },
      };

      const merged = reconcileOfflineFieldLevelMerge({ base, local, remote });

      // Ambas as edições em campos distintos são preservadas sem perda!
      expect(merged.mergedFields).toEqual({
        stageId: 'proposta',
        notes: 'Visita presencial realizada: cliente pediu proposta para 50 licenças',
        phone: '+5511999990000',
      });
      expect(merged.resolvedFromLocal).toEqual(['notes']);
      expect(merged.resolvedFromRemote).toEqual(['stageId']);
      expect(merged.conflictingFieldsResolvedByTimestamp).toEqual([]);
    });
  });
});
