# Parecer do Agente 09 (Silas): PR #811, exceção Semgrep para descoberta de tenants

Auditor (Agente 09): Silas
Runtime da Auditoria: Claude Code (Claude Sonnet 5.5), sessão e worktree separadas das do autor
Agente Avaliado (ID): 00 (Astra), editando arquivos do 99 (Vito) a pedido do Marcelo
Runtime do Avaliado: Claude Sonnet 5.5 (trailer dos commits)
Onda/Branch: sem onda / `agente/99-semgrep-varredura-orgs`
Hash/Commit Auditado: `9768c928880c51403c6de3187deb4a916339eb25` (head do PR conferida no início e no fim)
Base: `origin/main` `b09598acd47c433b0c7c3839eeb482971f772c95` (é o merge-base)
Missão: parecer independente do PR #811, B-10
Data: 2026-12-12

Nota de independência: autor e auditor usam o mesmo runtime. O prompt do 09 pede runtime diferente
por padrão; para um futuro APROVADO, o orquestrador humano deve registrar a exceção ou usar outro.

## Verificações de Gate
- [x] P1-P4 (Escopo e Simplicidade): o diff tem só os 4 arquivos esperados (`.semgrep.yml`, fixture, plano, handoff), sem código de produto.
- [x] Propriedade: `.semgrep.yml` é do 99 (revisão do 13); edição pelo 00 declarada no handoff e no corpo do PR. A revisão do 13 ainda não consta.
- [ ] Segurança/Tenancy (B-10): **não atendido** (achado A1).
- [ ] Evidências: o fixture passa no CI, mas não cobre os casos que quebram a exceção (A1).

## Achados e Pendências

### A1 (OBRIGATÓRIO, bloqueia): a exceção desliga o achado do bypass externo inteiro
`pattern-not-regex` não remove só a chamada permitida. No Semgrep 1.189.0 (versão pinada no CI),
`src/engine/Range_with_metavars.ml`, `difference_ranges`:

```ocaml
(* pattern-not-regex: x and y exclude each other *)
| Regexp -> included_in config x y || included_in config y x
```

O achado cai se o trecho casado pela regex estiver **dentro** dele. A regex roda sobre o texto do
arquivo, portanto vale também para comentário e string. Todos os blocos abaixo ficam sem achado:

```ts
// 1. chamada aninhada
requestContext.run({ bypassRls: true }, async () => {
  await prisma.lead.deleteMany();
  await requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true } }));
});
// 2. comentário (de linha ou de bloco)
requestContext.run({ bypassRls: true }, async () => {
  await prisma.lead.deleteMany();
  // requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true } }))
});
// 3. string
requestContext.run({ bypassRls: true }, async () => {
  await prisma.lead.deleteMany();
  const s = "requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true } }))";
});
// 4. $CTX diferente por fora
ctx.run({ bypassRls: true }, async () => {
  await prisma.lead.deleteMany();
  await requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true } }));
});
```

Isso contradiz o comentário da regra ("Qualquer outro model, campo ou consulta continua acusando") e
o corpo do PR. Uma única linha de comentário libera qualquer leitura ou escrita sob bypass naquele bloco.

Menor, mesma causa (OPCIONAL): a regex não tem limite de palavra, então `fakerequestContext.run(...)`
na forma permitida também é aceito.

O que **continua acusando**: outro model, campo a mais, `where` a mais, `.then()` encadeado, outra
consulta no mesmo callback sem a forma aninhada, e `ctx.run` na forma exata.

### Correção esperada (dono: 99, revisão 13)
1. Trocar o mecanismo para que só o achado cujo intervalo **é** a chamada permitida seja removido.
   Caminhos: helper governado em arquivo próprio (excluído por `paths`), previsto no plano PR-C;
   supressão `nosemgrep` pontual por linha; ou condição por metavariável sobre o argumento inteiro,
   com regex ancorada no início e no fim. Nenhum deles foi testado nesta auditoria.
2. Acrescentar ao fixture os casos 1 a 4 como `ruleid`, para o CI provar a correção.

### A2 (OBRIGATÓRIO, baixo): handoff descreve o mecanismo errado
`.agents/handoffs/00-para-13-99-semgrep-varredura-organizacoes-20261212.md` diz que se optou por
"`pattern-not` restrito"; o diff usa `pattern-not-regex`. Ajustar junto com A1.

### Cobertura dos PRs #779, #781, #798
A regex do SHA auditado casa o único bloco de bypass de cada um:

| PR | Head lida | Arquivo | `Semgrep SAST` hoje |
|---|---|---|---|
| #779 | `204778c1` | `retentionPurge.service.ts` | pass (run anterior) |
| #781 | `0c54c913` | `landingLeadRetention.worker.ts` | pass (run anterior) |
| #798 | `f90f26ca` | `followUp.worker.ts` | **fail** (run anterior à correção) |

Cobertos, sem SHA novo. Ressalva de operação (não testada): "Re-run" do Actions reutiliza o merge
commit antigo; para o #798 pegar a regra nova pode ser preciso um evento novo (fechar e reabrir).

### Outras leituras sob bypass que passam a ser aceitas
Na `main`, a exceção cobre 10 sites, todos a descoberta `organization.findMany({ select: { id: true } })`:
`stagnation-scanner.service.ts:147`, `autoAnonymizeDisqualified.worker.ts:53`,
`dailyExecutiveSummary.worker.ts:44`, `deduplication.worker.ts:37`, `coldCall.service.ts:91`,
`bitrixExtractionPurge.worker.ts:120`, `threecx.service.ts:560`, `agentMemoryCleanup.worker.ts:60`,
`swarmScheduler.service.ts:104`, `winLossAnalysis.worker.ts:154`.
Inclui services além de workers; é a mesma categoria e não é achado. Nenhuma leitura de outra forma
apareceu como aceita na `main` atual. O risco de A1 é para código novo, que é o que o baseline protege.

### Sobre a exceção na regra, frente ao plano PR-C
Uma exceção por categoria na própria regra é aceitável em princípio: `Organization` está em
`BYPASS_RLS_ALLOWED_MODELS`, a forma é estreita e evita supressões repetidas. Não é aceitável como
implementada (A1). Se não houver forma exata que o Semgrep garanta, usar o helper do plano.

## Comandos e resultados
| Comando | Resultado |
|---|---|
| `git fetch origin`; `git diff origin/main...9768c928` | 4 arquivos, +88/-5 |
| `gh pr view 811 --json headRefOid` | `9768c928…`, OPEN, draft |
| `gh pr checks 811` | ver abaixo |
| `gh run view --job 150858189197 --log` | registry: `Ran 112 rules on 3010 files: 0 findings`; fixtures: `All tests passed`; regras próprias (baseline `b09598ac`): `Ran 4 rules on 2 files: 0 findings` |
| `gh api repos/semgrep/semgrep/contents/src/engine/…?ref=v1.189.0` | semântica de `difference_ranges` citada em A1 |
| Simulação em Node: regex do SHA + contenção de intervalos | casos 1 a 4 suprimidos; controles acusados |
| Semgrep local | **NÃO EXECUTADO**: não instalado, daemon Docker parado, sem autorização para baixar |
| `tsc`, `lint`, testes | NÃO EXECUTADOS: o PR não altera código de produto (o `.ts` é fixture Semgrep) |

A1 se apoia no código-fonte do motor e na simulação, não em execução do Semgrep. O item 2 da
correção fornece a prova executada.

Checks no SHA, lidos em 2026-12-12: `Semgrep SAST` **pass**; RLS, CodeQL (JS/TS e Python),
Dependency Review, secret scan, Trivy, SBOM, Visual Regression Gate, validate-agent-rules e
Detectar escopo visual em pass; `application gate` e `SonarQube` **pending**; jobs visuais e semanal
em skipping. Check verde não cobre A1.

## Decisão
**REPROVADO**

Justificativa: a exceção abre leitura e escrita sob bypass de RLS sem achado, por aninhamento,
comentário ou string (B-10). Corrigir A1 e A2 e submeter o novo SHA. Este parecer não autoriza merge.
A `main` segue vermelha no Semgrep até a correção.
