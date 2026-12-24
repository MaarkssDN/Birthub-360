// Fixture de LACUNAS CONHECIDAS das regras próprias (.semgrep.yml) — registro do R3 do parecer
// G4 do PR-B (Silas), recontado em 2026-12-13 com semgrep 1.189.0.
// Não é código do produto: serve para `semgrep --test`. Não importar daqui.
//
// Convenção: `todoruleid:` = a regra DEVERIA casar e hoje NÃO casa (lacuna aberta, decisão do
// Marcelo: tratar ou aceitar, regra por regra, antes de promover a bloqueante). `ruleid:` =
// forma que a regra já cobre (trava contra regressão). Esta fixture NÃO afrouxa nenhuma regra e
// não é escaneada pelo gate (o scan do workflow usa --exclude tests).
// Se uma lacuna for tratada, trocar o `todoruleid` por `ruleid` no mesmo commit da regra.
import { PrismaClient as PC } from '@prisma/client';
import * as prismaPkg from '@prisma/client';

declare const req: any;
declare const db: any;
declare const requestContext: any;
declare const userInput: string;
declare const base: Record<string, unknown>;
declare function sink(value: unknown): void;

// ---- R3.1 organizationId vindo da requisição ------------------------------------------------
// ruleid: birthub.no-organization-id-from-request
const orgFromBodyRead = req.body.organizationId;

// todoruleid: birthub.no-organization-id-from-request
const orgFromParams = req.params.organizationId;

// todoruleid: birthub.no-organization-id-from-request
const orgFromHeader = req.headers['x-organization-id'];

// todoruleid: birthub.no-organization-id-from-request
const orgFromHeaderFn = req.header('x-organization-id');

// todoruleid: birthub.no-organization-id-from-request
const { organizationId: orgFromParamsDestructure } = req.params;

// todoruleid: birthub.no-organization-id-from-request
let { organizationId: orgLetDestructure } = req.body;

// todoruleid: birthub.no-organization-id-from-request
var { organizationId: orgVarDestructure } = req.query;

// ---- R3.2 bypass de RLS -----------------------------------------------------------------------
// ruleid: birthub.no-bypass-rls-outside-allowlist
requestContext.run({ ...base, bypassRls: true }, () => {});

// Bypass via variável: o objeto-armazenamento é montado fora da chamada.
const storeWithBypass = { tenantId: 'org-1', bypassRls: true };
// todoruleid: birthub.no-bypass-rls-outside-allowlist
requestContext.run(storeWithBypass, () => {});

// ---- R3.3 $queryRawUnsafe/$executeRawUnsafe genérico ------------------------------------------
// ruleid: birthub.no-raw-unsafe-query
sink(db.$queryRawUnsafe<number>(userInput));

// ruleid: birthub.no-raw-unsafe-query
db.$queryRawUnsafe<number>(userInput).then(() => {});

// ---- R3.4 PrismaClient via alias ------------------------------------------------------------
// ruleid: birthub.no-raw-prisma-outside-tenant-layer
const clientDirect = new PrismaClient();

// todoruleid: birthub.no-raw-prisma-outside-tenant-layer
const clientAliased = new PC();

// todoruleid: birthub.no-raw-prisma-outside-tenant-layer
const clientNamespace = new prismaPkg.PrismaClient();

declare const PrismaClient: new () => unknown;
export {
  orgFromBodyRead,
  orgFromParams,
  orgFromHeader,
  orgFromHeaderFn,
  orgFromParamsDestructure,
  orgLetDestructure,
  orgVarDestructure,
  storeWithBypass,
  clientDirect,
  clientAliased,
  clientNamespace,
};
