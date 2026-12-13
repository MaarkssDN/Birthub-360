// Fixture de teste da regra birthub.no-bypass-rls-outside-allowlist.
// Não é código do produto: serve para `semgrep --test`. Não importar daqui.
declare const requestContext: {
  run: (store: unknown, fn: () => void) => void;
  enterWith: (store: unknown) => void;
};

// ruleid: birthub.no-bypass-rls-outside-allowlist
requestContext.run({ tenantId: 'org-1', bypassRls: true }, () => {});

// ruleid: birthub.no-bypass-rls-outside-allowlist
requestContext.enterWith({ bypassRls: true });

// ok: birthub.no-bypass-rls-outside-allowlist
requestContext.run({ tenantId: 'org-1', bypassRls: false }, () => {});

// ok: birthub.no-bypass-rls-outside-allowlist
const doc = 'nunca usar bypassRls: true nem app.bypass_rls fora da allowlist';
// ok: birthub.no-bypass-rls-outside-allowlist
// bypassRls: true em comentário não é código e não pode casar.
declare const prisma: any;

// Varredura cross-tenant permitida: só os ids de Organization.
// ok: birthub.no-bypass-rls-outside-allowlist
requestContext.run({ bypassRls: true }, () =>
  prisma.organization.findMany({ select: { id: true } }),
);
// ok: birthub.no-bypass-rls-outside-allowlist
requestContext.run({ bypassRls: true }, async () =>
  prisma.organization.findMany({ select: { id: true } }),
);
// ok: birthub.no-bypass-rls-outside-allowlist
requestContext.run({ bypassRls: true }, async () => {
  const rows = await prisma.organization.findMany({ select: { id: true } });
  return rows;
});

// Tudo que foge dessa forma continua acusando.
// ruleid: birthub.no-bypass-rls-outside-allowlist
requestContext.run({ bypassRls: true }, () => prisma.lead.findMany({ select: { id: true } }));
// ruleid: birthub.no-bypass-rls-outside-allowlist
requestContext.run({ bypassRls: true }, () => prisma.organization.findMany());
// ruleid: birthub.no-bypass-rls-outside-allowlist
requestContext.run({ bypassRls: true }, () =>
  prisma.organization.findMany({ select: { id: true, name: true } }),
);
// ruleid: birthub.no-bypass-rls-outside-allowlist
requestContext.run({ bypassRls: true }, async () => {
  await prisma.lead.deleteMany();
  const rows = await prisma.organization.findMany({ select: { id: true } });
  return rows;
});

// A forma permitida não pode liberar o bloco em volta dela.
declare const ctx: typeof requestContext;
// ruleid: birthub.no-bypass-rls-outside-allowlist
requestContext.run({ bypassRls: true }, async () => {
  await prisma.lead.deleteMany();
  await requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true } }));
});
// ruleid: birthub.no-bypass-rls-outside-allowlist
requestContext.run({ bypassRls: true }, async () => {
  await prisma.lead.deleteMany();
  // requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true } }))
});
// ruleid: birthub.no-bypass-rls-outside-allowlist
requestContext.run({ bypassRls: true }, async () => {
  await prisma.lead.deleteMany();
  const s = 'requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true } }))';
});
// ruleid: birthub.no-bypass-rls-outside-allowlist
ctx.run({ bypassRls: true }, async () => {
  await prisma.lead.deleteMany();
  await requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true } }));
});
// ruleid: birthub.no-bypass-rls-outside-allowlist
requestContext.run({ bypassRls: true }, async () => {
  const rows = await prisma.organization.findMany({ select: { id: true, name: true } });
  return rows;
});
// ruleid: birthub.no-bypass-rls-outside-allowlist
requestContext.run({ bypassRls: true }, () =>
  prisma.organization.findMany({ where: { name: 'x' }, select: { id: true } }),
);

export { doc };
