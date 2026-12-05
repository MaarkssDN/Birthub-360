# PARECER 09-SILAS — INTEGRAÇÃO LOTE 1 (Segurança e LGPD) · `integracao/lote-1` @ `9acd8f1f06`

Auditor (Agente 09): Silas — sessão Claude Code (desktop). **Parecer de referência** do lote.

Executor: Antigravity. O parecer `09-parecer-LOTE-1-c152035-20261202.md` foi emitido no mesmo runtime do executor e **não é independente**; foi usado só como insumo (o H1 dele foi confirmado e está resolvido abaixo).

Hash auditado: `9acd8f1f06` (pai `c1520351f9`, que é o SHA do relatório de integração; o delta é a extração do H1). Base: `ca8662b68a`. Qualquer alteração depois deste hash invalida o review.

Data: 2026-12-02 · Missão: `AGENTE-09-20261202-LOTES-1-2-INTEGRACAO` · Roteiro: `LOTE-1-SEGURANCA-LGPD\04-PROMPT-SILAS-AUDITORIA.txt`.

## 1. Escopo
- `git log --first-parent ca8662b68a..9acd8f1f06` tem 9 merges `--no-ff`, na ordem da análise: `pend170`, `pend180`, `pend186`, `notes-main`, `pend185`, `waivers-saneamento`, `security-alerts`, `mobile-p0` e `res045-dependabot`.
- Depois deles: `e607d9eafa` (remove dependência espúria e regenera lockfiles), `c1520351f9` (formatação) e `9acd8f1f06` (extração do H1).
- São **exatamente as 9 branches liberadas** no `02-ACEITE`. As 4 marcadas FORA (`pii-logs`, `s50`, `p0-seguranca`, `res045-waivers-trivy`) não entraram ✔
- `onda-015/pend186` entrou com descongelamento registrado no aceite (C1) ✔

## 2. Integridade dos merges
`git merge-tree --write-tree` dos pais, comparado com a árvore real. **Nos 9 merges, só os arquivos em conflito diferem do merge automático**: nada não conflitante foi perdido.

| Merge | Conflitos | Resolução e avaliação |
|---|---|---|
| `778712404b` pend186 | `bugReport.api.ts` | versão da branch (superconjunto: mais chaves sensíveis — `auth_token`, `bearer`, `credential`, `signature` — no scrub da query e do hash) ✔ |
| `bddffe64e0` pend185 | `.trivyignore.yaml` | lado base: `vulnerabilities: []`. A branch tinha 3 waivers de picomatch, cujo advisory foi retirado upstream; a política da base é mais estrita ✔ |
| `29a69fa973` waivers-saneamento | `ci.yml`, `dependency-review.yml`, `AUDIT_WAIVERS.md` | workflows **iguais à base** (`allow-ghsas: ''`, `fail-on-severity: high`); `AUDIT_WAIVERS.md` com "Nenhum waiver ativo" mais histórico ✔ |
| `8650b5463a` security-alerts | `sanitizer.ts`, `pnpm-lock.yaml` | `sanitizer.ts` = base (mais completa: categorias de PII, Luhn, telefone e e-mail) **mais a correção de ReDoS da branch** (`\d(?:[ -]*\d){12,18}`) ✔. `pnpm-lock` é legado (skip-files) |
| `67bbc6384d` res045 | `package.json`, `package-lock.json`, `pnpm-lock.yaml` | mudanças das 3 branches de dependências **todas presentes** no `package.json` final: OTel 0.223.2 e auto-instrumentations 0.81.2, `react-router(-dom)` 7.18.7, glob 14.0.7, minimatch 11.0.10, `effect` 3.22.5 e `@capacitor/splash-screen`/`status-bar`. **Este merge introduziu `"react-example": "file:C:/Users/…/batch_integration_inventory"`**, removido em `e607d9eafa` (ver L1-3) |

- `e607d9eafa`: remove a dependência `file:` espúria e regenera `package-lock.json` (`npm install --package-lock-only`) e `pnpm-lock.yaml`.
- Lockfile final, comparado com a base: 7 pacotes adicionados, 145 removidos e 172 com versão alterada (sobretudo OTel); **todo `resolved` vem de `https://registry.npmjs.org/`**, com `integrity`, **sem `link` nem `file:`**. O `npm ci` do auditor instalou 2170 pacotes (exit 0).
- `c1520351f9`: formatação, com **AST idêntico** nos 4 arquivos.
- `9acd8f1f06`: `deriveTacticalGuidance` e `channelFromActivityTypeId` movidas para `dailyPlanGuidance.ts`. **Movimento puro**: só `export`, comentário de cabeçalho e import. `dailyPlan.service.ts` caiu de 1037 para **970 linhas** (**H1 resolvido**).

## 3. Arquivos compartilhados (dono = este lote)
`docker/postgres/Dockerfile`, `docker/postgres/docker-entrypoint-tls.sh`, `src/mobile/deeplinks/handler.ts`, `src/mobile/offline/sync.ts`, `tests/unit/mobile/deeplinksHandler.test.ts` e `tests/unit/mobile/onda3MobileSquad80.test.ts`: os blobs no lote são **idênticos** aos das branches de origem e aos dos lotes que também os trazem (L6 `onda-033`; L3 `t03`) ✔

Simulação para a consolidação (`merge-tree`): L1 × L2 **limpo**; L1 × ONDA-025-fixes (`024f208f3a`) **limpo**; L1 × e-mail institucional (`b883462b0b`) **limpo**.

## 4. Verificação independente do auditor
Ambiente: worktree própria `audit-09-4a0c450`, em detached `9acd8f1f06`, com **`npm ci` próprio do lockfile do lote** e `prisma generate`. A 1ª tentativa do `npm ci` falhou por erro de I/O do disco USB (`scandir … UNKNOWN -4094`); a 2ª deu exit 0. `npm ls --depth=0` sem pacote faltante nem inválido. `worktree-health.sh` → **APROVADO**. `MEILI_MASTER_KEY` da CI; `VITEST_MAX_WORKERS=1`.

| Verificação | Resultado |
|---|---|
| `biome lint src` | exit 0 |
| `format:check` equivalente à CI | exit 0 |
| `tsc --noEmit` | **exit 0**, 0 linhas |
| vitest das áreas do lote (`lib/audit`, `lib/queue`, `lib/security`, `lib/monitoring`, `lib/analytics`, `lib/__tests__`, `src/mobile`, `integrations/bitrix`, `bug-reports`, `notifications`, `prospecting`, `intelligence/tools`, `api-keys`, `lib/auth`, `tests/unit/{security,mobile,bootstrap,lib,features/bug-reports,features/prospecting}`) | **214 arquivos, 2115/2115** (inclui `cookie-security` e `frontend.test`/`staticBypass` em `tests/unit/bootstrap`) |
| `vitest.security.config.ts` (security gate) | **3 arquivos, 40/40** |
| `check:hotspots` | exit 1 **só** pelas 11 exceções vencidas em 2026-11-30, **pré-existentes na base** (renovadas no `024f208f3a`). `dailyPlan.service.ts` com **970 linhas: só aviso**. **Nenhum hotspot novo** |
| `lint:architecture` (depcruise) | 1 violação `no-cross-feature-imports` (`whatsapp.service.ts` → `cadence/domain/businessWindow.ts`), **pré-existente na base** e corrigida no `024f208f3a`. Nenhuma nova (2077 módulos) |
| T2 e M-P0-07 | `frontend.ts` = `d8b56f9629` (main); `cookie-security.ts` presente; `cadenceRun.worker` com `organizationId: { in: runOrgIds }` ✔ |
| ID fabricado (P0-03) | só o comentário conhecido em `PrismaCalendarSchedulerPort.ts:77` ✔ |
| Gitleaks 8.30.1 `ca8662b68a..c1520351f9` (20 commits) | regras padrão **no leaks found**; modo PR (config e ignore da ref) **no leaks found**. O delta `9acd8f1f06` é um movimento de código |
| PII | testes com PII sintética (CPF, e-mail e telefone de exemplo em `auditSanitizer`, `sentryScrub`, `posthogSanitize`); o lote **endurece** a sanitização (AuditLog/DLQ, Sentry, PostHog, bugReport, templates) |

**Não executado pelo auditor:** `test:integration` (inclui IDOR de notas e dailyPlan com Postgres), e2e, build, `npm audit` e build Android/iOS dos plugins Capacitor. Ficam para a validação da consolidação.

## 5. Achados
| # | Classe | Achado |
|---|---|---|
| H1 | — | **Fechado em `9acd8f1f06`**: `dailyPlan.service.ts` com 970 linhas, extração pura |
| L1-1 | Pré-existente | 11 exceções vencidas e violação depcruise da base: resolvidas no `024f208f3a` |
| L1-2 | Processo / propriedade | `package.json` (dono 00), `.github/workflows/**` (94), `android/**`, `ios/**` e `capacitor.config.ts` (Squad 80), compose e docker (93): alterados via branches liberadas no aceite, por ordem humana ✔. O `package-lock.json` foi **regenerado** (`--package-lock-only`), não mesclado: 172 versões mudaram além dos bumps declarados (dependências transitivas). Aceitável, porque tudo vem do registry com integrity e o `npm ci` passou, mas exige `npm audit` e build na consolidação |
| L1-3 | Registro (PII menor) | o merge `67bbc6384d` gravou no `package.json` um caminho local com o nome de usuário do Windows; `e607d9eafa` removeu. **Fica no histórico** (sem reescrita). A base já tem 36 arquivos com caminhos locais semelhantes |
| L1-4 | Consolidação | `apiKey.service.ts`, `bugReport.api.ts`, `main.tsx` e `outboundSync.ts` também são tocados por outros lotes ou pelos fixes (X1b). A simulação L1 × L2 e L1 × fixes é limpa; os demais ficam na integração dos lotes 3, 4 e 5 |

## 6. Decisão
**APROVADO COM RESSALVAS** — válido exclusivamente para `9acd8f1f06`.

- Escopo igual ao aceite.
- Merges íntegros, com resoluções corretas e mais estritas.
- Lockfile íntegro.
- Arquivos compartilhados idênticos.
- H1 corrigido.
- `tsc`, lint e format verdes.
- Unit das áreas: 2115/2115; security gate: 40/40.
- Sem hotspot nem violação nova.
- Gitleaks limpo.

Este parecer não autoriza merge, push nem deploy.

## Adendo de correção do auditor — 2026-12-03 (achado posterior; **altera a decisão**)
Na auditoria do LOTE 3, rodei `tests/unit/features/integrations/**`, que **não** estava nas áreas do vitest deste parecer (falha de cobertura do auditor). Resultado: **16 testes falham em 3 arquivos**, `outboundSync-dedup-edge.test.ts` (9), `outboundSync-dedup.test.ts` (5) e `syncActivityToBitrix.test.ts` (2), com `TypeError: prisma.bitrixSyncLog.findMany is not a function`.
- **Causa:** o `onda-027/pend170` (resolução de conexão multi-portal, `connectionResolver`) passou a chamar `prisma.bitrixSyncLog.findMany`, e os mocks de Prisma desses 3 testes só têm `create`.
- **Prova:** os mesmos 3 arquivos passam **26/26** em `4dffe261a0` (L2, `outboundSync.ts` da base, blob `9532a890`). O blob do teste é igual em todos os SHAs; o serviço muda para `482a49b9` a partir do pend170.
- **Correção mínima:** acrescentar `findMany: vi.fn().mockResolvedValue([])` ao mock de `bitrixSyncLog` nos 3 arquivos (e o que mais o resolver exigir), dono Squad 50.

**Decisão revista para `9acd8f1f06`: REPROVADO** (gate `test:unit` vermelho, introduzido pelo lote) até a correção ser feita e revalidada.
