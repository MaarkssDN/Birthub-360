# Parecer do Agente 09 (Silas) — REAUDITORIA INDEPENDENTE · Leva 2 · Segurança / CI / Mobile / Compose / Deps

- **Data:** 2026-12-01
- **Auditor:** Agente 09 — Silas (Auditoria Independente, regime SOMENTE-LEITURA em código)
- **Missão:** reauditar 5 refs corrigidas em 30/11/2026 que haviam sido avaliadas na rodada anterior.
- **Critério reproduzido (ESTRITO):** `format:check` (`biome format src`) vermelho na ref = REPROVADO. Complementado por: diff cirúrgico vs base, testes alegados, ausência de segredos e regressões óbvias.
- **Bases:** `ae395c348e` para refs 2–4; merge-base real `95db5dbd59` para a ref 1 (branch contém merge de main — auditei os 3 commits próprios da onda: `213562c95b`, `523799c55d`, `b7d5984d69`); merge-base `2f7feeaa2c` para a ref 5.

---

## Veredito consolidado

| # | Ref | Branch / Worktree | Veredito |
|---|-----|-------------------|----------|
| 1 | `b7d5984d69` | `chore/onda-020-security-suite-failopen` · `onda-020-failopen` | **APROVADO** |
| 2 | `1222c571e5` | `onda-016/pend134-105-175` · `onda-016-ci-cluster` | **APROVADO** |
| 3 | `dcd650838d` | `onda-015/pend186-mobile-security` · `onda-015-pend186` | **APROVADO_COM_RESSALVAS** |
| 4 | `25f1c4cfa9` | `onda-016/pend185-compose-secrets` · `onda-016-pend185` | **APROVADO_COM_RESSALVAS** |
| 5 | `0b31100bb4` | `onda-029/security-alerts` · `onda-029-security-alerts` | **APROVADO_COM_RESSALVAS** |

**Nenhuma ref REPROVADA.** O bloqueio anterior da ref 1 (format:check vermelho, 20 arquivos) está sanado.

---

## 1 · `b7d5984d69` — ONDA-020 fail-open + formatação — **APROVADO**

**Escopo auditado:** 3 commits próprios sobre o merge `9dbb4445c9` (`213562c95b` security suite/gate, `523799c55d` fix fail-open, `b7d5984d69` formatação biome). Diff: 34 arquivos, +712/−452.

**Evidências:**

- **Fix funcional fail-closed mantido** (`scripts/ci/security-gate.mjs`, commit `523799c55d`):
  - `rmSync(REPORT_PATH, { force: true })` antes da execução — relatório antigo nunca é relido;
  - `if (run.status !== 0) fail('Vitest saiu com código ...')` — cobre o caso A1 do parecer anterior (Vitest sai 1 com JSON `success:true`). Correto: `spawnSync` retorna `status=null` em sinal, e `null !== 0` também reprova — fail-closed nos dois caminhos.
- **format:check VERDE (critério estrito):** na worktree `onda-020-failopen`, `npx biome format src` → `Checked 2650 files in 73s. No fixes applied.` Exit 0. Os ~20 arquivos de drift foram efetivamente formatados pelo commit `b7d5984d69` (componentes v2, `App.tsx`, hooks, `cookie-security.ts` etc.).
- **Demais arquivos do commit base:** `.github/workflows/ci.yml` (+57, Security Gate), `.gitleaks.toml`/`.gitleaksignore` (allowlist classificada), `vitest.security.config.ts`, `tests/security/security-inventory.json` — coerentes com a descrição da onda; sem segredos no diff.
- **Observação menor (não bloqueante):** `spawnSync('npx', ...)` sem `shell:true` falharia em Windows local (`npx` é `npx.cmd`); o gate roda em CI ubuntu — sem impacto.

---

## 2 · `1222c571e5` — Cluster CI PEND-134/105/175 — **APROVADO**

**Escopo:** diff vs `ae395c348e` = exatamente 10 arquivos, +40/−37.

**Evidências:**

- **PEND-105 (`enforce-governance.yml`):**
  - `types: [opened, synchronize, reopened, ready_for_review]` — correto, cobre draft→ready sem push.
  - `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1` — **mesmo SHA usado em todos os outros ~37 workflows do repo** (verificado por grep em `.github/workflows/`); era o único outlier com `@v4` mutável. YAML válido (`yaml.safe_load` OK).
- **PEND-175 (drift biome):** os outros 9 arquivos (`bugReport.api.ts`, `LeadUseCases.ts`, `bitrix.webhook.ts`, `whatsapp.service.ts` + teste, `offlineSync.idempotency.test.ts`, `enrichment.service.ts`, `cnpjDiscovery.ts` + teste) são **reformatação pura** — zero mudança semântica (quebras de linha, wrapping de argumentos). `npx biome format` nos diretórios tocados → exit 0, sem fixes pendentes.
- **PEND-134 (auditoria de env vars em 25 workflows — "nenhuma correção necessária"):** evidência indireta consistente — a varredura mostra que todos os workflows já usam o pin SHA de `actions/checkout`; o cluster só precisou corrigir o workflow que fugia do padrão.
- **Sem segredos** no diff.

---

## 3 · `dcd650838d` — PEND-186 segurança mobile — **APROVADO_COM_RESSALVAS**

**Escopo:** 11 arquivos, +416/−9 (7 de produção + 3 testes novos + manifest Android).

**Evidências:**

- **`AndroidManifest.xml`:** `android:allowBackup="false"` mantido com comentário de justificativa PEND-186 (PII/LGPD, fila offline criptografada, restore = novo login). Correto.
- **Scrub PEND-186 cobre os vetores alegados:**
  - `bugReport.api.ts`: blocklist ampliada (`auth_token`, `bearer`, `credential(s)`, `signature`, `sig`) em query/hash/fallback regex — cliente;
  - `BugReportUseCases.ts`: `redactText` server-side em `url`/`route`/`userAgent` — segunda camada para clientes antigos e chamadas diretas à API. Correto e necessário (contexto é "estrutura livre do frontend").
  - `sentry.ts`: `beforeSend` com `scrubSentryEvent` (headers sensíveis → `undefined`, `cookies` removido, `sendDefaultPii:false`, scrub de URL/query/breadcrumbs, IP/email removidos) — vetores corretos.
  - `posthog-client.ts`: `sanitize_properties` + `person_profiles:'identified_only'` + scrub de CPF/cartão/Bearer/JWT/URL params — vetores corretos.
  - `localStorage`: `scrubInsecureLocalStorage()` (chaves `token`, `jwt`, `authToken`, `accessToken`, `refreshToken`, `bh360_*`, `auth_token`) agora invocado no **bootstrap** (`main.tsx`) e no **logout** (`AuthContext.tsx`, import dinâmico à prova de falha). A função já existia em `storage.ts` (PR#485); este commit faz a **fiação** que faltava — storage.ts recebeu apenas atualização de comentário.
- **Proteção existente não removida:** `sendDefaultPii`/`sanitize_properties` são aditivos; o purge de chaves é o comportamento pretendido (auth real = cookie better-auth).
- **format:check:** `npx biome format` nos arquivos tocados de `src/` → 12 arquivos, sem fixes pendentes (testes em `tests/` estão fora do `includes` do biome.json — só `src/**`, `server/**`, `scripts/**`).

**Ressalvas:**

1. **Testes não executados (limitação de ambiente):** 3 suítes novas existem e são bem-formadas (`tests/unit/lib/monitoring/sentryScrub.test.ts`, `tests/unit/lib/analytics/posthogSanitize.test.ts`, `tests/unit/features/bug-reports/bugReportUseCases.context.test.ts`), mas o vitest não conseguiu subir workers na worktree (node_modules é symlink para `onda-045-pend180`; timeout de worker >240s, 2 tentativas — threads e forks). Verificação ficou estática. Recomendo rodar `npm run test:unit` filtrado em ambiente sadio antes do merge.
2. **"Keychain/Keystore wired" não é verdade — e o código diz isso honestamente:** não existe plugin nativo de secure storage no projeto; `storage.ts` documenta que `InMemorySecureBackend` é session-scoped e que backend nativo é funcionalidade PREVISTA (Squad 80, missão própria). O entregável real é scrub + documentação — adequado a PEND-186, mas o registro da missão superestima o escopo. Sem ação corretiva.
3. **Observação:** o purge remove `localStorage['token']` etc. que `api.ts`/`sse.ts`/`useDatabase.ts` ainda leem como fallback — correto (auth é cookie), mas sessões legadas baseadas em token morrem no primeiro bootstrap pós-update. Comportamento intencional e documentado; registrar no changelog do release.

---

## 4 · `25f1c4cfa9` — PEND-185 compose secrets + Trivy — **APROVADO_COM_RESSALVAS**

**Escopo:** 3 commits (`38bbc8719f` composes+TLS, `0328dc4c4d` docker-publish+.env.example, `25f1c4cfa9` lock+relatório). 9 arquivos, +237/−49.

**Evidências:**

- **Defaults fracos eliminados nos overlays auditados:** todos os `${VAR:-change-this-*}` e afins em `docker-compose.services.yml`, `docker-compose.postgres-local.yml` e `docker-compose.opensource.yml` viraram `${VAR:?msg}` fail-closed (Flowise, OpenWebUI, n8n, Superset ×2, Infisical ×2, LiveKit, Chatwoot, Plane, Langfuse ×5, ClickHouse, Grafana, MinIO). Restantes `:-` são exclusivamente credenciais dev-local `prospector_*`/`APP_DB_PASSWORD`/`MIGRATOR_DB_PASSWORD`, documentados no cabeçalho do compose como "padrão aceito do projeto para a stack descartável local" — coerente com a decisão de 2026-09-08 (Postgres local só para testes).
- **TLS movido para runtime:** `docker/postgres/Dockerfile` não gera mais `server.key` em build (chave privada não viaja na imagem); `docker-entrypoint-tls.sh` gera o par cert/chave na 1ª inicialização se ausente, com comentário correto sobre não usar PGDATA (initdb abortaria) e sobre `sslmode=require`. Correto e melhora real de higiene.
- **`docker-publish.yml`:** `environment: production`, `security-events: write`, build `push:false`+`load:true` com cache GHA, Trivy `exit-code:'1'` HIGH/CRITICAL `ignore-unfixed` com waivers em `.trivyignore.yaml`, `limit-severities-for-sarif:true`, upload SARIF + artefato, e **push só depois do scan passar**. YAML válido. Pins SHA consistentes com o restante do repo.
- **`.env.example`:** somente placeholders (`CHANGE_ME_*`, campos vazios); `MINIO_ROOT_PASSWORD=` vazio + `${MINIO_ROOT_PASSWORD:?}` = fail-closed em dev também. Nenhum segredo real.
- **format:check:** ref não toca `src/` — critério não aplicável (verificado: nenhum arquivo `src/**` no diff).

**Ressalvas:**

1. **Default fraco residual no compose principal:** `docker-compose.yml:31` mantém `MEILI_MASTER_KEY=${MEILI_MASTER_KEY:-birthhub_meili_master_key}` (arquivo fora do diff, documentado no run report como "dev local documentado"). O critério estrito "nenhum default fraco restante nos composes" não é 100% atendido — é um resíduo consciente e de baixo risco (stack local descartável), mas deve constar como débito ou ser corrigido em follow-up.
2. **`.trivyignore.yaml` com `expired_at: 2026-11-30` — JÁ VENCIDO na data deste parecer (2026-12-01):** o waiver de `deepmerge-ts` (GHSA-ggr8-5vv4-36mx e CVE correlato) expirou; pelo próprio contrato do arquivo, o Trivy voltará a reportar o achado e o **gate bloqueante do docker-publish falhará** até o waiver ser renovado em `docs/security/AUDIT_WAIVERS.md` + `.trivyignore.yaml`. Fail-closed funcionando como projetado, mas operacionalmente o publish está bloqueado até renovação — ação requerida do Squad 90/dono do waiver.
3. `LITELLM_MASTER_KEY=sk-atlas-master` permanece no `.env.example` — pré-existente na base (não introduzido pela ref); valor de exemplo dev, mas vale higiene futura.

---

## 5 · `0b31100bb4` — ONDA-029/PEND-179 ReDoS + deps — **APROVADO_COM_RESSALVAS**

**Escopo:** branch contém 3 commits sobre `2f7feeaa2c`: `8b9d3050a6` (SSRF em `cnpj.ts` + teste — ONDA-029-T02, commit extra além dos 2 declarados, mas dentro da onda e com teste), `a5cd8b9bba` (ReDoS + doc apiKey) e `0b31100bb4` (deps + locks). Diff efetivo vs merge-base: 9 arquivos.

**Evidências:**

- **Regexes determinísticas/lineares — verificado:**
  - `sanitizer.ts`: `(?:\d[ -]*?){13,19}` (quantificador preguiçoso aninhado, backtracking polinomial) → `\d(?:[ -]*\d){12,18}` — cada iteração termina em dígito; `[ -]*` só consome separadores, sem ambiguidade de partição. Linguagem aceita equivalente (13–19 dígitos com separadores). Correto.
  - `zodSanitizer.ts`: lookahead negativo aninhado → `<script\b[^>]*>[\s\S]*?<\/script\s*>` (lazy até o primeiro fechamento) — linear, sem regressão funcional (tag não fechada não era removida antes também).
  - `apiKey.service.ts`: apenas comentário documentando falso positivo `js/insufficient-password-hash` (SHA-256 de token 32B é prática correta). Sem mudança de código.
- **Deps sem downgrade:** `@opentelemetry/auto-instrumentations-node ^0.79.0 → ^0.81.2` (upgrade; lock resolve `instrumentation-http@0.223.2` ≥ 0.222.0 exigido). `pnpm-workspace.yaml` + `package.json` overrides: `effect: ^3.22.5` → pnpm-lock resolve `effect@3.22.5` em todo o grafo (grep: nenhuma `effect@3.1x/3.2x<22` residual).
- **Lock regenerado é legítimo:** as entradas `@capacitor-*` novas no `pnpm-lock.yaml` correspondem a deps **já presentes em `package.json` na base** (`@capacitor-community/speech-recognition`, `filesystem`, `share`, `core@8.5.2` — verificado em `2f7feeaa2c:package.json` e `0b31100bb4:package.json`, idênticos). O lock estava stale; a regeneração sincronizou, não puxou nada além do declarado. `package-lock.json` foi sincronizado em paralelo (npm é o instalador dos scripts).
- **format:check:** `npx biome format` nos 4 arquivos `src/` tocados → sem fixes pendentes.
- **Sem segredos** no diff de código.

**Ressalvas:**

1. **Testes não executados (mesma limitação de ambiente da ref 3):** `cnpj.service.test.ts` (71 linhas novas, cobre SSRF/allowedHosts) e os testes dos sanitizers não puderam rodar — vitest sem worker na worktree. Verificação estática apenas; recomendo execução antes do merge.
2. **`package-lock.json` carrega metadado inconsistente (pré-existente):** `node_modules/@prisma/config` declara `"effect": "3.20.0"` (pin interno do pacote Prisma), mas a resolução efetiva é `effect@3.22.5` via override — já era assim na base; não introduzido pela ref. O alerta Dependabot deve fechar pela resolução, mas se o scanner ler o metadado declarado, pode persistir ruído — validar no painel após merge.
3. Commit extra `8b9d3050a6` (SSRF `cnpj.ts`) não estava na descrição da missão (que citava 2 commits) — escopo benigno e alinhado à onda; registrar para rastreabilidade.

---

## Limitações gerais deste parecer

- **Execução de testes unitários:** inviável nas worktrees auditadas (node_modules compartilhado via symlink para `onda-045-pend180`; workers vitest estouram timeout >240s em Windows). Toda alegação de teste foi verificada estaticamente (arquivos existem, imports corretos, asserções coerentes com o código). Recomendo um passe de `npm run test:unit` nos arquivos de escopo antes do merge.
- **Verificação de SHA→tag do actions/checkout:** o SHA `3d3c42e5...` não pôde ser resolvido contra o upstream (offline); a confiança vem da uniformidade — é o pin já adotado em ~37 workflows do próprio repo.
- Auditoria feita em regime somente-leitura; nenhum arquivo de código foi modificado. Única escrita: este parecer.

**Assinatura:** Agente 09 (Silas) — Auditor Independente · 2026-12-01
