// Fixture de teste da regra birthub.no-raw-prisma-outside-tenant-layer.
// Não é código do produto: serve para `semgrep --test`. Não importar daqui.
// ok: birthub.no-raw-prisma-outside-tenant-layer
import { prisma } from '../../src/lib/prisma.js';
// ok: birthub.no-raw-prisma-outside-tenant-layer
import { getTenantPrisma } from '../../src/lib/tenant-prisma.js';

declare const PrismaClient: new () => unknown;
// ruleid: birthub.no-raw-prisma-outside-tenant-layer
const rawClient = new PrismaClient();

export const scoped = (organizationId: string) => getTenantPrisma(organizationId);
export { prisma, rawClient };
