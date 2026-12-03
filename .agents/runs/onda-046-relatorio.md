# ONDA-046 — Relatório de execução (lean@1 + validadores)

Agente / Onda / Branch: 00 — Astra (executor) · ONDA-046 · `onda-046/context-lean-validators`
Base: `origin/main` @ `057b25f44af78b1f49cee94b430211b9491416a5` (árvore limpa antes de iniciar)
Autorização humana: DEL-V3-01..04, DEL-V3-12 ratificadas; DEL-V3-06 autorizada exclusivamente para a ONDA-046. NO-GO global mantido. DEL-V3-05 e DEL-V3-07..11 pendentes.

## Divergência de base (registrada)
O relatório V3 mediu o checkout local `D:\Github\Birthub-360` (463 skills, ~36.106 tokens). `origin/main` tem 442 skills; 21 skills (13 das 23 pessoais, entre outras) só existem em `integracao/consolidacao-final`. A onda usou `origin/main`; o checkout de referência foi medido em modo somente leitura e está no benchmark.

## Entregas (IMPLEMENTADO + TESTADO)
| Item | Arquivo |
|---|---|
| Perfil `lean@1` (eager ≤ 3.000 tokens) + perfis frontend/backend/secops/recovery | `.agents/context-profiles/*.json` |
| Roteamento sob demanda de todas as skills (grupos por regex; 0 skills sem grupo específico) | `.agents/context-profiles/skill-triggers.json` |
| Medidor/benchmark | `scripts/ci/check-skill-budget.mjs`, `.agents/runs/onda-046-benchmark-tokens.json` |
| Validadores Unicode / No-Personal-Paths / Catalog | `scripts/ci/check-unicode-safety.mjs`, `validate-no-personal-paths.mjs`, `validate-catalog-references.mjs` (+ `lib/`) |
| Iterative Retrieval (lazy) | `.agents/skills/iterative-retrieval/SKILL.md` |
| Política MCP (≤ 2 por padrão) | `docs/orchestration/POLITICA_MCP.md` |
| Catálogo pessoal (23 skills, SHA-256 por arquivo, plano não destrutivo) | `.agents/runs/onda-046-catalogo-pessoal-sha256.json` |
| Proveniência + SHA-256 dos componentes | `.agents/runs/onda-046-proveniencia.json` |
| Baseline de caminhos pessoais (16 achados pré-existentes, 6 arquivos) | `.agents/runs/onda-046-no-personal-paths-baseline.json` |
| Testes (19, positivos e negativos) | `tests/unit/scripts/onda-046-context-validators.test.ts` |
| Handoff (package.json/CI) | `.agents/handoffs/onda-046/00-para-00-package-scripts-ci.md` |

## Resultados medidos (base `origin/main`, 442 skills)
| Métrica | Antes (todas eager) | lean@1 | Redução |
|---|---|---|---|
| Catálogo de descrições — tokens est. (chars/4) | 33.748 | 511 | 98,49% |
| Catálogo de descrições — tokens BPE (cl100k_base) | 29.763 | 556 | 98,13% |
| **Piso real (descrições + roteador + skill-triggers.json)** — est. | 33.748 | 2.359 | 93,01% |
| **Piso real** — BPE | 29.763 | 2.969 | 90,02% |
Checkout de referência (463 skills, somente leitura): 35.337 tokens est. (31.353 BPE). Skills removidas: **0**.
Escopo do ganho (correção após revisão 78 Oz): os 98% referem-se ao **catálogo de descrições**; o contexto inicial real inclui o `skill-triggers.json`, que o roteador manda ler — piso de 2.359 (est.) / 2.969 (BPE) tokens, dentro do orçamento de 3.000 (a folga em BPE é pequena). Cada skill roteada acrescenta ~2,5k tokens; o ganho por tarefa é estimado em ~60–85% (estimativa derivada, NÃO medida em sessão real). O `check-skill-budget` agora aplica o orçamento ao piso real.

## Gates locais
- `npm run typecheck` (`tsc --noEmit`): 0 erros — **após** `prisma generate` local (o `npm ci --ignore-scripts` não gera o client; a 1ª execução falhou por isso, ambiental).
- `npm run lint` (`biome lint src`): exit 0 (1.523 warnings pré-existentes).
- Testes: `tests/unit/scripts` + `tests/unit/architecture`: 14 arquivos, 143 testes passando (19 novos).
- Validadores em `--strict` na árvore: unicode 0 acionáveis; personal-paths 0 novos vs baseline; catalog 0 problemas / 0 sem roteamento; skill-budget dentro do orçamento.
- Gitleaks nos 20 arquivos novos: sem vazamentos.
- NÃO EXECUTADO: `test:integration`, `test:e2e`, `build`, `npm audit`, `lint:architecture` completo (onda não toca `src/`; gate de integração fica para a leva de merge).

## Achados
1. Único conteúdo BiDi/ZWJ do repositório (`exploratory-testing/references/tours.md`) é dado de teste legítimo → allowlist documentada no validador; conteúdo intocado.
2. 2 skills (`vercel-composition-patterns`, `vercel-react-native-skills`) usam `description:` multilinha; o parser inicial as lia como vazias — corrigido e coberto por teste.
3. Armadilha de CRLF: arquivos `.mjs` com CRLF quebram o Vitest (`SyntaxError` no shebang). `.gitattributes` já exige LF; o `biome format` (lineEnding auto) no Windows reintroduz CRLF — conferir com Node, não com `grep`.

## Guardrails (modo advisory)
Todos os validadores saem 0 por padrão; `--strict` é opt-in. Nenhum hook, nenhuma instalação global, nenhuma alteração em AGENTS.md/CLAUDE.md/package.json/prompts. Lean@1 é declarativo: nenhum harness foi alterado para carregá-lo (ativação depende de decisão humana).

## Proveniência
Nenhum código do ECC (`4adeee6732a12d1540f49a4d50a38ce8c97f9a53`, MIT) foi baixado ou copiado; componentes são reimplementações independentes do conceito. Ver manifesto.

## Rollback
Nada foi mergeado. Para descartar: não integrar a branch (nenhum efeito em `main`). Se integrada e precisar reverter: `git revert <SHA do commit da onda>` remove todos os arquivos novos; lean@1 não está ligado a nenhum harness, então reverter não altera o comportamento de sessões. Skills originais e as 23 pessoais permanecem intocadas no catálogo.

## Pendências / próxima onda
- Humano: decidir se ativa `lean@1` em algum harness; autorizar scripts em `package.json` e job advisory (handoff aberto).
- Copiar as 23 pessoais para o catálogo independente (plano pronto; exige autorização de execução).
- Re-medir após integrar `consolidacao-final` (463 skills).
- ONDA-047 (DEL-V3-07) segue pendente de autorização.
