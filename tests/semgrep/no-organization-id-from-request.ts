// Fixture de teste da regra birthub.no-organization-id-from-request.
// Não é código do produto: serve para `semgrep --test`. Não importar daqui.
declare const req: {
  body: Record<string, string> | undefined;
  query: Record<string, string>;
  tenantId: string;
};

// ruleid: birthub.no-organization-id-from-request
const fromBody = req.body.organizationId;

// ruleid: birthub.no-organization-id-from-request
const fromBodyOptional = req.body?.organizationId;

// ruleid: birthub.no-organization-id-from-request
const fromBodyFallback = (req.body ?? {}).organizationId;

// ruleid: birthub.no-organization-id-from-request
const fromQuery = req.query.organizationId;

// ruleid: birthub.no-organization-id-from-request
const { organizationId, sessionId } = req.body;

// ruleid: birthub.no-organization-id-from-request
const { organizationId: orgAlias } = req.query;

// ruleid: birthub.no-organization-id-from-request
const { organizationId: orgFromFallback } = req.body ?? {};

// ok: birthub.no-organization-id-from-request
const fromSession = req.tenantId;

export {
  fromBody,
  fromBodyOptional,
  fromBodyFallback,
  fromQuery,
  organizationId,
  sessionId,
  orgAlias,
  orgFromFallback,
  fromSession,
};
