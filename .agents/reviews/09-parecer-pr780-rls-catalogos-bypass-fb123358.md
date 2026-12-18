Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 13 Nilo — catálogos globais sem escrita aberta + inventário do bypass Lead/AILog (DEM-20261211-006) — PR #780 (draft) — REAUDITORIA após merge da `main`
Runtime do Avaliado: não informado (merge feito pelo agente 00, autor "Claude")
Onda/Branch: agente/13-rls-catalogs-bypass → **main** (base trocada depois que o #773 entrou)
Hash/Commit Auditado: fb12335830ca565693467163d41974b28bd78aa1 — commit de merge, pais 6deb596536033b6c23ee9250deb28964c39bcf32 (SHA aprovado antes) e acd86aee3525dd23d7ee2ff07b1b85c392d014cf (`main`, com #773 e #786). Head lido pela API (`pulls/780`) e pela ref `+refs/heads/agente/13-rls-catalogs-bypass` no início da auditoria: o mesmo. Base da API: `main` em acd86aee.
Parecer anterior: 09-parecer-pr780-rls-catalogos-bypass-6deb5965.md (APROVADO com condições C-1 a C-3)
Parecer: APROVADO, com condições de merge (C-1 a C-3)

## O merge é só a `main` (sem resolução de conflito)
- `git merge-tree --write-tree 6deb5965 acd86aee` sai sem conflito (rc 0) e gera a árvore d59bffb58cdc…, **idêntica** à árvore de fb123358. Logo, o commit é o merge automático, sem nenhuma edição manual nem resolução de conflito.
- `git diff 6deb5965 fb123358` é byte a byte igual a `git diff dd241dc9 acd86aee` (o que entrou na `main` desde o merge-base): 80 arquivos, +9975/−1329, mesma lista. Nada além da `main`.
- Diff do PR contra a `main` (`acd86aee...fb123358`, igual ao diff de dois pontos): **13 arquivos, +702/−1**, os mesmos 13 do Nilo; o patch é byte a byte igual a `dd241dc9...6deb5965`. Os 13 arquivos não mudaram entre 6deb5965 e fb123358.

## Arquivos auditados (sha256, 16 primeiros hex)
- Sem mudança desde o parecer anterior: `rls-policy-analysis.ts` 79aab29d290f3c89, `check-rls-coverage.ts` 08ed2876ead93a99, `rls-catalog-write-isolation.test.ts` fc4b52ae9f047f4c, `bypass-rls-lead-ailog-inventory.test.ts` d3a5d0a8020ecbee; handoffs idem.
- `tests/integration/rls-ci-catalog-proof.test.ts` c2f711901d6b685d, agora vindo da `main` (#773).

## Evidências reproduzidas (auditor, worktree em detached HEAD em fb123358)
- `npx vitest run -c vitest.unit.config.ts tests/unit/security/rls-policy-analysis.test.ts tests/unit/architecture/bypass-rls-lead-ailog-inventory.test.ts`: 2 arquivos, **21/21 passam**. O inventário de bypass continua exato com a `main` nova (o #786 não criou chamador novo de bypass em `Lead`/`AILog`).
- `npx tsx scripts/security/check-rls-coverage.ts`: **exit 0**, 9 AVISOS de catálogo rastreados (handoff 13→12) + "OK — 139 tabelas tenant-bearing com RLS + policy verificadas (4 allowlist)".
- `npx tsc --noEmit`: exit 2, com 12 erros, **todos fora do PR, causados pelo ambiente local**: `src/components/ui/DataTable.tsx` e `src/features/contacts/components/ContactList.tsx` (vindos da `main` pelo #769) acusam `Cannot find module '@tanstack/react-table'`. A dependência está em `package.json:149` (8.21.3), mas o `node_modules` compartilhado deste ambiente é anterior ao #769 e não a tem. Não instalei o pacote (regra). O type check que vale é o do `application gate`.
- Biome: `tests/` fica fora de `files.includes`; em `scripts/security/check-rls-coverage.ts` o lint acusa `noAssignInExpressions` (`:55`) e `noCommaOperator` (`:91`), e o format diverge, **iguais na `main`** (`:49`/`:85` lá). Esse é o O-4 do #773, não do PR.
- **NÃO EXECUTADO por mim:** integração (sem Postgres). Fica para o CI.

## CI do SHA (check-runs `filter=latest`, consulta às 04:18 UTC de 12/12)
- Gate **em andamento, sem resultado**. 15 check-runs: 2 `skipped` (Trivy semanal, baselines visuais manuais: não se aplicam a PR), `CodeQL / javascript-typescript` `in_progress`, e 12 `queued` (`RLS — cobertura de Row Level Security`, `SonarQube`, `Semgrep SAST`, `CodeQL / python`, `Trivy — gate de PR`, `Dependency Review`, `SBOM`, `validate-agent-rules`, `Detectar escopo visual`, `Central Birth Hub 360 / trivy scan`, `/ dependency review`, `/ secret scan`).
- O run `Central Birth Hub 360 Release` (48929670506) está `queued`; o job `application gate` ainda não aparece como check-run.
- Nenhuma conclusão `failure` até agora. Este parecer **não atesta** o CI deste SHA; ver C-1.

## Achados e Pendências
### CONDIÇÕES DE MERGE
- **C-1** O #773 já entrou e a base agora é `main`, então resta só o CI: o `application gate` e os scanners (`RLS`, Trivy, CodeQL, Semgrep, Dependency Review, `SonarQube`) precisam ficar verdes **em fb123358**. Falha só no passo "Verify AI" com Groq HTTP 429 é cota externa, não bloqueia. Se o head mudar (outro merge da `main`, correção), exige novo parecer.
- **C-2 (ordem de merge com #781 e #783; sem mudança)** `tests/unit/architecture/bypass-rls-lead-ailog-inventory.test.ts:23-29` congela 5 chamadores de bypass sobre `Lead`, entre eles `autoAnonymizeDisqualified.worker.ts` (`:25`, tirado do bypass pelo #783, head a933d238) e `landingLeadRetention.worker.ts` (`:28`, tirado pelo #781, head 9dd93065). Os dois seguem abertos, draft, base `main`, sem merge (consulta às 04:16 UTC). Quem atualiza a lista:
  - se o #780 entrar **antes**: o #781 tem de remover `landingLeadRetention.worker.ts` e o #783 tem de remover `autoAnonymizeDisqualified.worker.ts` da lista no próprio PR (senão o teste quebra no gate deles, que é o comportamento desejado);
  - se o #781 e/ou o #783 entrarem **antes**: o #780 (agente 13 Nilo) tem de tirar o(s) worker(s) correspondente(s) da lista antes do merge, o que muda o SHA e exige novo parecer;
  - se os dois saírem, sobram 3 chamadores, e a asserção `BYPASS_RLS_ALLOWED_MODELS.includes('Lead')` (`:89`) continua exigindo `Lead` na allowlist, o que está correto.
- **C-3 (decisão do Marcelo; sem mudança)** D-1: a migration dos catálogos muda quem escreve em `Plan`, `Integration`, `JobRole`, `Agent*`, `Capability*`, `Role*Grant`, e os seeds passam a precisar de `DIRECT_URL`. Não bloqueia este PR, que só traz gate e proposta.

### OPCIONAL (herdados, sem mudança)
- **O-3** `app_is_platform_catalog_writer()` na SQL proposta sem `SET search_path`.
- **O-4** Registrar no handoff 13→12 que esvaziar `KNOWN_OPEN_CATALOG_WRITE_FINDINGS` faz parte do PR da migration.

## Decisão
**APROVADO com condições** (commit fb12335830ca565693467163d41974b28bd78aa1): o delta desde 6deb5965 é exatamente o merge automático da `main` (árvore igual à do `merge-tree`, patch igual ao da `main`), o diff do PR contra a `main` continua sendo só os 13 arquivos do Nilo, e unit + `check-rls-coverage` passam. Não é mergeável enquanto o CI deste SHA não terminar verde (C-1) e a ordem com #781/#783 (C-2) não for combinada.

- Não atesta integração por execução própria (sem Postgres), nem o type check (ambiente local sem `@tanstack/react-table`), nem o CI, que estava em andamento. Qualquer alteração depois deste SHA exige novo parecer. Não autoriza merge (exige ordem expressa do Marcelo).
