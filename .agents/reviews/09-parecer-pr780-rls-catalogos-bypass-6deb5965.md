Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 13 Nilo — catálogos globais sem escrita aberta + inventário do bypass Lead/AILog (DEM-20261211-006) — PR #780 (draft) — REAUDITORIA
Runtime do Avaliado: não informado (commits com autor "Claude")
Onda/Branch: agente/13-rls-catalogs-bypass → **agente/13-rls-ci-proof** (ainda empilhado sobre o #773)
Hash/Commit Auditado: 6deb596536033b6c23ee9250deb28964c39bcf32 — commit de merge de `agente/13-rls-ci-proof` (dd241dc90) sobre b12c5e0db. Contra b12c5e0db muda só `tests/integration/rls-ci-catalog-proof.test.ts` (+18/−8), idêntico ao head do #773 (sha256 c2f711901d6b685d). Head lido pela API no início da auditoria: o mesmo.
Parecer anterior: 09-parecer-pr780-rls-catalogos-bypass-b12c5e0d.md (BLOQUEADO)
Parecer: APROVADO, com condições de merge (C-1 a C-3)

## Arquivos auditados (sha256, 16 primeiros hex)
- Os 13 arquivos do parecer anterior estão inalterados (mesmos hashes: `rls-policy-analysis.ts` 79aab29d290f3c89, `check-rls-coverage.ts` 08ed2876ead93a99, `rls-catalog-write-isolation.test.ts` fc4b52ae9f047f4c, `bypass-rls-lead-ailog-inventory.test.ts` d3a5d0a8020ecbee, handoffs idem).
- `tests/integration/rls-ci-catalog-proof.test.ts` — c2f711901d6b685d (vem do #773, aprovado em dd241dc9).

## Verificações de Gate
- [x] O-1 do parecer anterior (falha herdada do #773): resolvido pelo merge de dd241dc90; a prova `rls-ci-catalog-proof` passa aqui também.
- [x] Escopo e mérito: sem mudança desde b12c5e0d (ver parecer anterior). Nenhum código de produção alterado; migration e workers seguem como handoff para os donos.
- [ ] `application gate`, Trivy, CodeQL e Semgrep **continuam sem rodar** neste PR, porque a base é `agente/13-rls-ci-proof` (ver C-1).

## Evidências reproduzidas (auditor, worktree em detached HEAD no SHA)
- `vitest.unit.config.ts tests/unit/security/rls-policy-analysis.test.ts tests/unit/architecture/bypass-rls-lead-ailog-inventory.test.ts`: 2 arquivos, 21/21 passam.
- `npx tsx scripts/security/check-rls-coverage.ts`: exit 0, 9 AVISOS de catálogo rastreados + "OK — 139 tabelas tenant-bearing … (4 allowlist)".
- `npx tsc --noEmit`: exit 0, sem erros.
- Biome: arquivos de `tests/` ignorados pela configuração; `scripts/security/*` mantém o O-4 do #773 (fora de `format:check`).
- **NÃO EXECUTADO por mim:** integração (sem Postgres). Resultado abaixo é do CI.

## CI do SHA (check-runs `filter=latest`)
- 3 checks, todos verdes: `SonarQube`, `SonarCloud Code Analysis`, `validate-agent-rules`.
- Log do `SonarQube` (job 150434462784): unit 1127 arquivos / 9730 testes passam (1 pulado); integração 125 arquivos, 859 passam / 47 pulados, com `✓ rls-ci-catalog-proof.test.ts (3 tests)` e `✓ rls-catalog-write-isolation.test.ts (46 tests | 45 skipped)` — os 45 pulados são o esperado enquanto a migration dos catálogos (handoff 13→12) não existe.
- O `SonarQube` cobre unit + integração; não cobre type check, build nem os scanners de segurança do `application gate`.

## Achados e Pendências
### CONDIÇÕES DE MERGE
- **C-1** Só depois do #773 (dd241dc9) entrar na `main`. Em seguida mudar a base do #780 para `main` e obter o `application gate` (e Trivy/CodeQL/Semgrep) verde. Se o head continuar 6deb5965, este parecer vale com esse CI; se o head mudar (merge da `main`, correção), exige novo parecer.
- **C-2 (ordem de merge com #781 e #783)** `tests/unit/architecture/bypass-rls-lead-ailog-inventory.test.ts:23-29` congela 5 chamadores de bypass sobre `Lead`, entre eles `autoAnonymizeDisqualified.worker.ts` (`:25`, tirado do bypass pelo #783, head a933d238) e `landingLeadRetention.worker.ts` (`:28`, tirado pelo #781, head 9dd93065). Os dois estão abertos, base `main`, sem merge. Quem atualiza a lista:
  - se o #780 entrar **antes**: o #781 tem de remover `landingLeadRetention.worker.ts` e o #783 tem de remover `autoAnonymizeDisqualified.worker.ts` da lista no próprio PR (senão o teste quebra no gate deles — o comportamento desejado);
  - se o #781 e/ou o #783 entrarem **antes**: o #780 (agente 13 Nilo) tem de tirar o(s) worker(s) correspondente(s) da lista antes do merge, o que muda o SHA e exige novo parecer;
  - se os dois saírem, sobram 3 chamadores e a asserção `BYPASS_RLS_ALLOWED_MODELS.includes('Lead')` (`:89`) continua exigindo `Lead` na allowlist — correto.
- **C-3** D-1 do parecer anterior segue para o Marcelo (migration dos catálogos muda quem escreve em `Plan`, `Integration`, `JobRole`, `Agent*`, `Capability*`, `Role*Grant`; seeds passam a precisar de `DIRECT_URL`). Não bloqueia este PR, que só traz gate e proposta.

### OPCIONAL (herdados, sem mudança)
- **O-3** `app_is_platform_catalog_writer()` na SQL proposta sem `SET search_path`.
- **O-4** Registrar no handoff 13→12 que esvaziar `KNOWN_OPEN_CATALOG_WRITE_FINDINGS` faz parte do PR da migration.

## Decisão
**APROVADO com condições** (commit 6deb596536033b6c23ee9250deb28964c39bcf32): a falha herdada do #773 sumiu e unit + integração passam no CI; o conteúdo próprio já tinha mérito confirmado. Não é mergeável enquanto C-1 não se cumprir (CI completo com base `main`) e a ordem com #781/#783 (C-2) não for combinada.

- Não atesta integração por execução própria (sem Postgres) nem a prova em PG16 relatada pelo autor. Qualquer alteração depois deste SHA exige novo parecer. Não autoriza merge (exige ordem expressa do Marcelo).
