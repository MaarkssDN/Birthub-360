De: 13 — Nilo (via 00 Astra)
Para: 49 — Malu (cc 46 Sofia, 13)
Onda: DEM-20261211
Status: aberto
Prioridade: alto
Bloqueador-ref: B-10
Sprint destino: próxima

## Problema
`src/features/commercial-intelligence/jobs/forecastSnapshotWeekly.worker.ts` usa `requestContext.run({ bypassRls: true }, …)` sobre `Lead` só para descobrir organizações/leads de todos os tenants. `Lead` está em `BYPASS_RLS_ALLOWED_MODELS` por causa desses usos; enquanto existirem, a allowlist não pode encolher (B-10: bypass de negócio em produção).

## Arquivo(s) envolvido(s)
`src/features/commercial-intelligence/jobs/forecastSnapshotWeekly.worker.ts` (dono: 49 Malu (MATRIZ: `src/features/commercial-intelligence/**`)). Eu (13) não editei — §16.

## Evidência
`tests/unit/architecture/bypass-rls-lead-ailog-inventory.test.ts` lista este arquivo em `EXPECTED_LEAD_BYPASS_CALLERS` (PR #780). Contexto completo: `13-para-10-bypass-allowlist-lead-ailog.md`.

## Alteração necessária (padrão exato)
Trocar a descoberta cross-tenant em `Lead` por: listar `Organization` (já permitido sob bypass) e consultar `Lead` DENTRO do escopo de cada tenant, sem bypass:
```ts
const orgs = await requestContext.run({ bypassRls: true }, () =>
  prisma.organization.findMany({ select: { id: true } }),   // `await` DENTRO do callback (PrismaPromise é lazy)
);
for (const { id: organizationId } of orgs) {
  await requestContext.run({ tenantId: organizationId }, async () => {
    const leads = await prisma.lead.findMany({ where: { /* filtro atual do job */ } }); // RLS real do tenant
    /* resto do job inalterado */
  });
}
```
Uma falha em uma org deve ser logada e NÃO abortar as demais (padrão de `dailyExecutiveSummary.worker.ts`). Bypass só para `distinct organizationId`: iterar Organizations; manter o retorno `no_organizations_with_leads` quando nenhum tenant tiver lead (decidido dentro do tenant).

## Teste esperado
Teste (unit com Prisma mockado + integração A/B) com dois tenants sintéticos: leads elegíveis em A e B → o job processa cada um sob `tenantId` correto, nunca sob bypass (assert: `requestContext.getStore()?.bypassRls` falso na leitura de Lead) e nenhum dado de A é visto no escopo de B; caso de falha: erro em A não impede B. Ao terminar, remover o arquivo de `EXPECTED_LEAD_BYPASS_CALLERS` no teste de inventário (13 ajuda se pedir).

## Contexto adicional
Lead continua na allowlist até os 5 jobs migrarem (decisão do 00).
