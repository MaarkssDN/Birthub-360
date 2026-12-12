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
export { doc };
