# Parecer do Agente 09 (Silas): PR #811, nova auditoria no SHA 3c1b3a80

Auditor (Agente 09): Silas
Runtime da Auditoria: Claude Code (Claude Sonnet 5.5), sessão e worktree separadas das do autor
Agente Avaliado (ID): 00 (Astra), editando arquivos do 99 (Vito) a pedido do Marcelo
Runtime do Avaliado: Claude Sonnet 5.5 (trailer dos commits)
Onda/Branch: sem onda / `agente/99-semgrep-varredura-orgs`
Hash/Commit Auditado: `3c1b3a801ba7f4f97bb2ef0ae78c8d22c6e8c9d3` (head da PR conferida no início e no fim)
Base: `origin/main` `b09598acd47c433b0c7c3839eeb482971f772c95` (é o merge-base)
Missão: parecer independente do PR #811, B-10
Parecer anterior: REPROVADO em `9768c928` (`09-pr811-semgrep-varredura-orgs-9768c928-20261212.md`)
Data: 2026-12-12

## Exceção de mesmo runtime
Autor e auditor usam o mesmo runtime, e o prompt do 09 pede runtime diferente por padrão. O
orquestrador humano autorizou a exceção. Origem: mensagem entre sessões do 00, **que é o autor do
PR**, citando o chat do 00: à pergunta "Você autoriza a exceção de mesmo runtime para o parecer do
#811?", o Marcelo respondeu "Sim, autorizo". Vale só para o #811 e não é ordem de merge. Não houve
confirmação direta do Marcelo na sessão do auditor.

## Verificações de Gate
- [x] P1-P4 (Escopo e Simplicidade): 4 arquivos (`.semgrep.yml`, fixture, plano, handoff), +135/-4, sem código de produto.
- [x] Propriedade: `.semgrep.yml` é do 99 (revisão do 13); edição pelo 00 declarada no handoff. A revisão do 13 ainda não consta.
- [x] Segurança/Tenancy (B-10): A1 resolvido; nenhuma forma de leitura ou escrita além da permitida passou pela exceção.
- [x] Evidências: fixtures executados no CI do SHA, com os casos que antes quebravam a exceção.

## Achados anteriores
- **A1 (resolvido).** `pattern-not-regex` saiu. A exceção usa `pattern-not`, que no Semgrep 1.189.0
  só remove o achado quando os dois intervalos se contêm um ao outro, isto é, quando o achado é a
  própria chamada permitida (`Range_with_metavars.ml`, `difference_ranges`). Os casos 1 a 4 (chamada
  aninhada, comentário, string, `$CTX` diferente por fora) são fixtures `ruleid` e passaram no CI.
- **A2 (resolvido).** O handoff descreve o mecanismo atual e registra a reprovação de `9768c928`.

## Tentativas de quebrar a nova regra
| Tentativa | Resultado | Prova |
|---|---|---|
| Permitida aninhada, em comentário, em string, sob outro contexto | acusa | fixture executado |
| Outro model; `findMany()` sem argumento; `select` com campo a mais (arrow e bloco); `where` a mais | acusa | fixture executado |
| `deleteMany` antes da descoberta no mesmo bloco | acusa | fixture executado |
| Instrução entre o `findMany` e o `return` | acusa (bloco exige a sequência exata) | leitura do motor |
| Callback com parâmetro; argumento extra em `run` ou em `findMany`; `.then()` | acusa | leitura do motor |
| `enterWith` na forma da varredura | acusa (não há exceção para `enterWith`) | leitura da regra |
| `select`/argumento com spread, variável ou constante no lugar de `true` | acusa (texto difere da regex) | leitura do motor |

As linhas marcadas como "leitura" não foram executadas.

## Observações (OPCIONAL, não bloqueiam)
- O objeto de contexto casa parcialmente: `{ bypassRls: true, outra: x }` também é aceito. A consulta
  liberada continua sendo só os ids de `Organization`.
- Um fixture `ruleid` com instrução entre o `findMany` e o `return` provaria no CI a linha hoje
  apoiada só em leitura.
- A exceção vale para qualquer arquivo fora de `paths.exclude`, inclusive services e rotas, não só
  workers. A regra limita o que é lido, não quem lê.

## Cobertura dos PRs #779, #781, #798
As três formas correspondem aos três fixtures `ok` (arrow, arrow async, bloco async com `rows`).

| PR | Head lida | `Semgrep SAST` lido hoje |
|---|---|---|
| #779 | `204778c1` | pass (run anterior) |
| #781 | `0c54c913` | pass (run anterior) |
| #798 | `f90f26ca` | **fail** (run anterior à correção) |

Os três seguem OPEN e draft. Cobertos sem SHA novo, segundo a correspondência de formas; a regra nova
não foi executada contra eles. Não testado: "Re-run" do Actions reutiliza o merge commit antigo, e o
#798 pode precisar de um evento novo (fechar e reabrir) para pegar a regra.

## Outras leituras sob bypass
Na auditoria de `9768c928`, a exceção cobria 10 sites da `main`, todos
`organization.findMany({ select: { id: true } })` (lista naquele parecer); a `main` não mudou desde
então. A regra nova é mais estreita que a anterior, portanto não amplia esse conjunto.

## Exceção na regra, frente ao plano PR-C
Aceitável: `Organization` está em `BYPASS_RLS_ALLOWED_MODELS`, a forma é exata, está documentada no
plano e tem fixtures dos dois lados. Evita supressões repetidas e não exige SHA novo dos PRs já
revisados. A decisão do 13 como revisor da regra continua necessária.

## Comandos e resultados
| Comando | Resultado |
|---|---|
| `git diff origin/main...3c1b3a80 --stat` | 4 arquivos, +135/-4 |
| `gh pr view 811` | head `3c1b3a80`, OPEN, draft, MERGEABLE |
| `gh run view --job 150860434772 --log` (Semgrep SAST) | registry: `Ran 112 rules on 3010 files: 0 findings`; fixtures: 4 vezes `1/1: ✓ All tests passed`; regras próprias (baseline `b09598ac`): `Ran 4 rules on 2 files: 0 findings` |
| `gh api …/actions/jobs/150860746149` (application gate) | success: lint, Prettier, typecheck, testes de arquitetura, unitários, integração, build, smoke e E2E |
| `gh pr checks 811` | ver abaixo |
| Semgrep, `tsc`, `lint` e testes locais | **NÃO EXECUTADOS**: Semgrep não instalado e Docker parado; o restante vem do CI do SHA |

Checks no SHA, lidos em 2026-12-12 após o fim do gate: `application gate`, `Semgrep SAST`, SonarQube,
SonarCloud, RLS, CodeQL (JS/TS e Python), Dependency Review, secret scan, Trivy, SBOM, build, Visual
Regression Gate, Detectar escopo visual e validate-agent-rules em **pass**. Em skipping: baselines
visuais manuais, Visual Regression e Trivy semanal. Nenhum pendente ou em falha.

## Pendências fora deste parecer
- Concordância do Agente 13 (Nilo).
- Ordem expressa do Marcelo para merge, por PR e SHA.
- A `main` segue vermelha no Semgrep até o merge; o resultado no push para a `main` não foi testado.

## Decisão
**APROVADO** para o SHA `3c1b3a801ba7f4f97bb2ef0ae78c8d22c6e8c9d3`.

Justificativa: A1 e A2 resolvidos, fixtures executados no CI, checks do SHA sem falha nem pendência.
Qualquer commit novo no PR invalida este parecer. Este parecer não autoriza merge nem marca o PR como
ready.
