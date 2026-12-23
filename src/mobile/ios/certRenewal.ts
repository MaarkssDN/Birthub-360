export interface IosSigningCertificateMetadata {
  profileName: string;
  bundleId: string;
  expiresAt: Date;
}

export interface CertificateRenewalDecision {
  profileName: string;
  bundleId: string;
  daysRemaining: number;
  status: 'VALID' | 'RENEWAL_REQUIRED' | 'EXPIRED' | 'INVALID';
  fastlaneCommand: string | null;
}

export const IOS_CERT_RENEWAL_THRESHOLD_DAYS = 14;

// Bundle ID real do app (project.pbxproj/capacitor.config.ts/Fastfile).
export const EXPECTED_IOS_BUNDLE_ID = 'br.com.birthhub360.prospector';

export function evaluateIosSigningCertificateHealth(
  cert: IosSigningCertificateMetadata,
  now: Date = new Date(),
): CertificateRenewalDecision {
  // Fail-closed: data inválida, perfil sem nome ou bundle divergente nunca
  // são tratados como certificado válido deste app.
  if (
    Number.isNaN(cert.expiresAt.getTime()) ||
    Number.isNaN(now.getTime()) ||
    cert.profileName.trim().length === 0 ||
    cert.bundleId !== EXPECTED_IOS_BUNDLE_ID
  ) {
    return {
      profileName: cert.profileName,
      bundleId: cert.bundleId,
      daysRemaining: Number.NaN,
      status: 'INVALID',
      fastlaneCommand: null,
    };
  }

  const diffMs = cert.expiresAt.getTime() - now.getTime();
  const daysRemaining = Math.floor(diffMs / (24 * 60 * 60 * 1000));

  if (daysRemaining < 0) {
    return {
      profileName: cert.profileName,
      bundleId: cert.bundleId,
      daysRemaining,
      status: 'EXPIRED',
      fastlaneCommand: 'bundle exec fastlane ios renew_certificates',
    };
  }

  if (daysRemaining <= IOS_CERT_RENEWAL_THRESHOLD_DAYS) {
    return {
      profileName: cert.profileName,
      bundleId: cert.bundleId,
      daysRemaining,
      status: 'RENEWAL_REQUIRED',
      fastlaneCommand: 'bundle exec fastlane ios renew_certificates',
    };
  }

  return {
    profileName: cert.profileName,
    bundleId: cert.bundleId,
    daysRemaining,
    status: 'VALID',
    fastlaneCommand: null,
  };
}
