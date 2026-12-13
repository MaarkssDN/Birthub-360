De: 13 (Nilo)
Para: 00 (Astra), com ciência do 99 (Vito) e do 09 (Silas)
Onda: —
Status: resolvido
Prioridade: alto
Bloqueador-ref: B-10
Sprint destino: atual

# Concordância do 13 com o PR #811: CONCORDO

- PR: https://github.com/MaarkssDN/Birthub-360/pull/811 (`agente/99-semgrep-varredura-orgs`)
- SHA avaliado: `3c1b3a801ba7f4f97bb2ef0ae78c8d22c6e8c9d3` (head do PR no início e no fim)
- Base: `origin/main` `b09598acd47c433b0c7c3839eeb482971f772c95` (merge-base)
- Vale só para esse SHA. Commit novo no PR invalida esta concordância.
- Não é ordem de merge e não substitui o parecer do 09. O PR segue em rascunho.
- Runtime: Claude Code (Claude Sonnet 5.5), o mesmo do autor, em sessão e worktree separadas.

## Respostas (escopo: revisor de `birthub.no-bypass-rls-outside-allowlist`, B-10)

1. **A exceção só aceita a descoberta de tenants?** A consulta liberada é só
   `prisma.organization.findMany({ select: { id: true } })` sob `bypassRls`, em `run`, nas três
   formas dos fixtures `ok`. `enterWith` não tem exceção.
2. **Abre outra leitura ou escrita?** Não encontrei nenhuma. Nos 26 casos adversariais `FLAG` abaixo,
   todos acusaram. Na árvore do SHA, a regra deixa de acusar 10 sites, todos essa descoberta, e não
   passa a acusar nada novo (antiga 45, nova 35).
3. **Exceção na regra é aceitável frente ao plano PR-C?** Sim. A política de supressão do plano
   proíbe `nosemgrep` sem aprovação e exclusão por pasta; esta exceção é estrutural, tem categoria e
   motivo no `.semgrep.yml` (como o cabeçalho exige), fixtures dos dois lados e nota no plano.
   `Organization` está em `BYPASS_RLS_ALLOWED_MODELS`. Não exijo o helper governado para esta forma.

Limites da concordância: vale para essa forma exata. Não é precedente para outro model, campo ou
consulta, nem aprova as demais categorias do inventário.

## Executado
| O quê | Resultado |
|---|---|
| `git diff origin/main...3c1b3a80` | 4 arquivos, sem código de produto |
| `semgrep --test` nos 4 fixtures, imagem `semgrep/semgrep:1.189.0`, `--network none` | 4 × `All tests passed` |
| 31 casos adversariais, regra do SHA e regra da `main` | 26 `FLAG` acusam; 2 `PASS` aceitos; 3 informativos aceitos |
| Scan de `src server.ts worker.ts scripts` no SHA, regra da `main` x regra do SHA (2613 arquivos, 0 erros) | 45 → 35 achados da regra; 10 aceitos; 0 novos |
| `gh pr checks 811`, `gh run view --job 150860434772 --log` | `Semgrep SAST` pass; fixtures `All tests passed`; checks obrigatórios vistos em pass |

A imagem foi baixada do Docker Hub com autorização do Marcelo nesta sessão. Liguei o Docker Desktop
para isso.

Os 10 sites aceitos: `stagnation-scanner.service.ts:147`, `autoAnonymizeDisqualified.worker.ts:53`,
`dailyExecutiveSummary.worker.ts:44`, `deduplication.worker.ts:37`, `coldCall.service.ts:91`,
`bitrixExtractionPurge.worker.ts:120`, `threecx.service.ts:560`, `agentMemoryCleanup.worker.ts:60`,
`swarmScheduler.service.ts:104`, `winLossAnalysis.worker.ts:154`.

## Só lido
- Diff da regra, fixtures, plano, handoff do 00 e os dois pareceres do 09.
- `async-context.ts`: `run()` ancora o contexto até o thenable terminar, então a forma sem `async`
  executa a consulta dentro do contexto.
- `prisma-interceptors.ts`: em produção o bypass só vale para `BYPASS_RLS_ALLOWED_MODELS`.
- Nos 10 sites, por busca textual, há trabalho por tenant sob `run({ tenantId })`. Não auditei o
  corpo inteiro de cada job.

## Não executado
`tsc`, `lint`, testes unitários, de integração e e2e, e teste com dois tenants em banco: o PR não
altera código de produto nem política RLS (o `.ts` alterado é fixture do Semgrep).

## Observações (OPCIONAL, não bloqueiam)
- O objeto de contexto casa parcialmente: `{ bypassRls: true, qualquerCampo }` é aceito, mesmo se o
  campo for uma chamada. Ela é avaliada antes de `run`, fora do bypass, e uma `PrismaPromise` guardada
  no contexto não é executada. A consulta sob bypass continua sendo só a dos ids.
- A exceção vale em qualquer arquivo fora de `paths.exclude`, inclusive services e rotas. Devolver a
  lista de ids de tenants numa resposta HTTP continuaria sem achado desta regra: olhar em revisão.
- Os 10 sites saem do inventário da categoria B; atualizar a contagem do plano na revisão mensal.

## Teste esperado
Nenhum adicional antes do merge. Se o PR mudar, repetir fixtures e casos abaixo.

## Casos adversariais
Rótulo na linha anterior a cada caso: `FLAG` deve acusar, `PASS` deve aceitar, `INFO` é observação.

```ts
import { requestContext } from '../x';
declare const prisma: any, db: any, flag: boolean, extra: any, id: boolean, q: any;
// Cada caso: rótulo na linha anterior. PASS = deve ser aceito, FLAG = deve acusar.
// FLAG extra-entre-findMany-e-return
requestContext.run({ bypassRls: true }, async () => { const rows = await prisma.organization.findMany({ select: { id: true } }); await prisma.lead.deleteMany(); return rows; });
// FLAG extra-antes
requestContext.run({ bypassRls: true }, async () => { await prisma.lead.deleteMany(); const rows = await prisma.organization.findMany({ select: { id: true } }); return rows; });
// FLAG extra-depois-do-return
requestContext.run({ bypassRls: true }, async () => { const rows = await prisma.organization.findMany({ select: { id: true } }); return rows; await prisma.lead.deleteMany(); });
// FLAG retorna-outra-consulta
requestContext.run({ bypassRls: true }, async () => { const rows = await prisma.organization.findMany({ select: { id: true } }); return prisma.lead.findMany(); });
// FLAG retorna-rows-e-consulta
requestContext.run({ bypassRls: true }, async () => { const rows = await prisma.organization.findMany({ select: { id: true } }); return [rows, await prisma.lead.findMany()]; });
// FLAG segunda-declaracao-no-const
requestContext.run({ bypassRls: true }, async () => { const rows = await prisma.organization.findMany({ select: { id: true } }), x = await prisma.lead.deleteMany(); return rows; });
// FLAG destructuring-com-default
requestContext.run({ bypassRls: true }, async () => { const [a = await prisma.lead.deleteMany()] = await prisma.organization.findMany({ select: { id: true } }); return a; });
// FLAG then-encadeado
requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true } }).then(() => prisma.lead.findMany()));
// FLAG virgula
requestContext.run({ bypassRls: true }, () => (prisma.lead.deleteMany(), prisma.organization.findMany({ select: { id: true } })));
// FLAG parametro-default
requestContext.run({ bypassRls: true }, async (x = prisma.lead.deleteMany()) => prisma.organization.findMany({ select: { id: true } }));
// FLAG arg-extra-no-run
requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true } }), prisma.lead.deleteMany());
// FLAG arg-extra-no-findMany
requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true } }, extra));
// FLAG include
requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ include: { users: true } }));
// FLAG select-e-include
requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true }, include: { users: true } }));
// FLAG select-relacao
requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true, users: true } }));
// FLAG spread-no-select
requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true, ...extra } }));
// FLAG spread-no-arg
requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true }, ...extra }));
// FLAG select-duplicado
requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true }, select: { id: true, name: true } }));
// FLAG id-variavel
requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: flag } }));
// FLAG id-shorthand
requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id } }));
// FLAG argumento-variavel
requestContext.run({ bypassRls: true }, () => prisma.organization.findMany(q));
// FLAG findFirst
requestContext.run({ bypassRls: true }, () => prisma.organization.findFirst({ select: { id: true } }));
// FLAG updateMany
requestContext.run({ bypassRls: true }, () => prisma.organization.updateMany({ data: { name: 'x' } }));
// FLAG outro-client
requestContext.run({ bypassRls: true }, () => db.organization.findMany({ select: { id: true } }));
// FLAG enterWith
requestContext.enterWith({ bypassRls: true });
// FLAG callback-por-referencia
requestContext.run({ bypassRls: true }, q);
// PASS forma-basica
requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true } }));
// PASS contexto-com-campo-extra
requestContext.run({ bypassRls: true, tenantId: 'x' }, () => prisma.organization.findMany({ select: { id: true } }));
// INFO contexto-com-chamada
requestContext.run({ bypassRls: true, z: prisma.lead.deleteMany() }, () => prisma.organization.findMany({ select: { id: true } }));
// INFO bypass-duplicado-spread
requestContext.run({ ...extra, bypassRls: true }, () => prisma.organization.findMany({ select: { id: true } }));
// INFO function-expression
requestContext.run({ bypassRls: true }, async function () { return prisma.organization.findMany({ select: { id: true } }); });
```
