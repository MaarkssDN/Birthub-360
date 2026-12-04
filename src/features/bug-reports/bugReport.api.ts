import { api } from '../../lib/api.js';
import { getRecentLogs } from '../../lib/clientLogger.js';

export type BugReportSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface CreateBugReportPayload {
  title: string;
  description: string;
  severity: BugReportSeverity;
  /** Playbook comercial ativo no momento do relato — vem de useActivePlaybook(), não hardcoded
   *  aqui, para não acoplar este módulo genérico a um valor específico. O campo se chama `brand`
   *  porque é o nome já gravado no contexto do report; ver src/config/playbooks.ts. */
  brand?: string;
}

export interface CreateBugReportResult {
  id: string;
  status: string;
}

// PEND-186: lista mantida em sincronia com o fallback regex abaixo e com o hash check.
// `auth_token`/`bearer`/`credential`/`signature` cobrem variações vistas em fluxos OAuth e
// deep links; o servidor ainda reaplica redactText (BugReportUseCases) como segunda camada.
const SENSITIVE_QUERY_PARAM =
  /^(?:token|access_token|refresh_token|id_token|auth_token|auth|code|secret|apikey|api_key|password|jwt|session|bearer|credential|credentials|signature|sig)$/i;

/**
 * Remove parâmetros sensíveis (ex.: ?token=, ?access_token=, ?code=) da URL antes de enviar
 * no contexto técnico do relato, preservando origem, caminho e parâmetros não sensíveis.
 */
export function sanitizeReportUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const keysToDelete: string[] = [];
    for (const key of parsed.searchParams.keys()) {
      if (SENSITIVE_QUERY_PARAM.test(key)) {
        keysToDelete.push(key);
      }
    }
    for (const key of keysToDelete) {
      parsed.searchParams.delete(key);
    }
    if (
      parsed.hash &&
      /(?:token|access_token|refresh_token|id_token|auth_token|code|secret|bearer|credential|signature)=/i.test(
        parsed.hash,
      )
    ) {
      parsed.hash = '';
    }
    return parsed.toString();
  } catch {
    return rawUrl.replace(
      /([?&#](?:token|access_token|refresh_token|id_token|auth_token|auth|code|secret|api_?key|password|jwt|session|bearer|credential|credentials|signature|sig)=)[^&#]*/gi,
      '$1[REDACTED]',
    );
  }
}

/** Monta o contexto técnico automático (URL, user agent, viewport, últimos logs) — o mesmo para
 *  todo relato, por isso vive aqui e não em cada chamador do botão. */
function buildContext(brand?: string) {
  return {
    url: sanitizeReportUrl(window.location.href),
    route: window.location.pathname,
    brand,
    userAgent: navigator.userAgent,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    recentLogs: getRecentLogs(),
  };
}

export const bugReportApi = {
  create: (payload: CreateBugReportPayload) =>
    api.post<CreateBugReportResult>('/api/bug-reports', {
      title: payload.title,
      description: payload.description,
      severity: payload.severity,
      context: buildContext(payload.brand),
    }),
};
