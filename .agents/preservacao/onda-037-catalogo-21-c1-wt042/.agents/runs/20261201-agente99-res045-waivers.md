# RUN — Agente 99 (Vito) · RES-045-01 & RES-045-03 (Waivers Trivy, `onda-029` e Evidências `W-179-01..06`)

- **Missão:** `RES-045-01` (saneamento de `.trivyignore.yaml`) + apoio `RES-045-03` (inspeção read-only de `onda-029/security-alerts` e pacote `W-179-01..06`)
- **Agente:** `99 — Vito` (Squad 90 · AppSec, SAST e Secret Scanning)
- **Data:** 2026-12-01 (atualizado pós-reconciliação em 2026-12-03)
- **Base:** `3ac2307523c9bbec2e9261d72c6e430536365f3e` (`onda-036/saneado-candidata-20261129`)
- **Branch entregue (aditiva via Git plumbing, sem alterar checkout principal):** `agente/99-res045-waivers-trivy` @ `041b3aa349203ab6db39349c894ae697f823d697`
- **Restrições cumpridas:** zero merge na `main`, zero push/force-push, zero deploy, zero exclusão/edição de branches/worktrees existentes, zero `npm ci`, zero alteração de working tree além deste relatório, zero rotação/dismiss no GitHub e zero exposição de segredos.

---

## 1. `RES-045-01` — Saneamento de `.trivyignore.yaml` e Reconciliação com `7fca35c9da`

### 1.1 Comparativo entre refs e verificação nos lockfiles de `3ac2307523`

| Referência | Total de entradas | Expiradas em `2026-11-30` | Válidas (`2026-12-17`) | Observação |
|---|---|---|---|---|
| `3ac2307523` (`onda-036/saneado-candidata-20261129`) | 40 | 37 | 3 (`picomatch`) | Baseline da missão |
| `c6edaf20cc` (`onda-045/p0-seguranca`, T2) | 30 | 27 | 3 (`picomatch`) | Removeu 10 (`deepmerge-ts`, `source-map-js`, `undici`, `@vitest/mocker`) |
| `4fdf2bdbe8` (`onda-016/pend185-compose-secrets`) | 3 | 0 | 3 (`picomatch`) | Removeu todas as 37 expiradas |
| **`041b3aa349` (`agente/99-res045-waivers-trivy`)** | **3** | **0** | **3 (`picomatch`)** | **Removeu todas as 37 expiradas sobre `3ac2307523` (diff exclusivo em `.trivyignore.yaml`)** |
| `7fca35c9da` (`onda-045/pend178-waivers`, pós-01/12) | **0** | **0** | **0** | Reconciliou também `picomatch` (`GHSA-FC5Q-39XC-VJPF` withdrawn upstream em 2026-11-18) → `vulnerabilities: []` |

Versões comprovadas nos três lockfiles varridos pelo Trivy em `3ac2307523` (`pnpm-lock.yaml` e `agente-codigo-local/bun.lock` estão em `skip-files` em `.github/workflows/security-trivy.yml`):

| Pacote | IDs removidos (37 no total, todos `expired_at: 2026-11-30`) | `package-lock.json` (raiz) | `agente-codigo-local/package-lock.json` | `landing/package-lock.json` |
|---|---|---|---|---|
| `deepmerge-ts` | `GHSA-ggr8-5vv4-36mx`, `CVE-2026-40345` | `8.0.2` | ausente | ausente |
| `better-auth` | `GHSA-44JH-23M7-HPCF`, `GHSA-44jh-23m7-hpcf`, `GHSA-R4XP-PRCW-77QF`, `GHSA-r4xp-prcw-77qf`, `GHSA-965C-763C-88JM`, `GHSA-965c-763c-88jm` | `1.7.14` | ausente | ausente |
| `dompurify` | `GHSA-CG2G-XH64-V4Q7`, `GHSA-cg2g-xh64-v4q7`, `GHSA-MRV2-3PQR-J5JR`, `GHSA-mrv2-3pqr-j5jr`, `GHSA-C6GR-QVV4-5V3F`, `GHSA-c6gr-qvv4-5v3f` | `3.4.17` | ausente | ausente |
| `brace-expansion` | `GHSA-Q2HR-2G5M-VWHR`, `GHSA-q2hr-2g5m-vwhr`, `GHSA-QHR7-859C-M2P7`, `GHSA-qhr7-859c-m2p7`, `GHSA-6J4F-FJ2G-MC7P`, `GHSA-6j4f-fj2g-mc7p`, `GHSA-G57G-F23G-4646`, `GHSA-g57g-f23g-4646`, `GHSA-V53P-9FQP-M79J`, `GHSA-v53p-9fqp-m79j` | `2.1.7` e `5.0.13` | ausente | ausente |
| `nodemailer` | `GHSA-PRGH-XP8R-P3M5`, `GHSA-prgh-xp8r-p3m5`, `GHSA-7X8W-G892-F33R`, `GHSA-7x8w-g892-f33r` | `10.2.1` | ausente | ausente |
| `source-map-js` | `CVE-2026-93749` | `1.2.2` | `1.2.2` | `1.2.2` |
| `undici` | `CVE-2026-84961`, `CVE-2026-19534`, `GHSA-xjj6-f33q-929c`, `GHSA-4qv8-2p9j-2685`, `GHSA-f72v-6w45-q472` | `6.29.1`, `7.30.1`, `7.30.2`, `8.12.3` | ausente | ausente |
| `@vitest/mocker` | `GHSA-qxg6-89mg-rqv8`, `GHSA-xp26-3454-mjgp` | `4.1.12` | ausente | ausente |
| `re2js` | `CVE-2026-116795` | ausente | `2.9.1` | ausente |

**Mantidos na branch `041b3aa349` (3 entradas — único conjunto ativo segundo o escopo de partida):**
- `GHSA-FC5Q-39XC-VJPF` (`expired_at: 2026-12-17`) — `picomatch@4.0.7` nos 3 lockfiles (`<=4.0.7` sem patch upstream à época da criação do waiver; tooling dev/build/lint/test fora do runtime de produção; dono: Agente 00 / Agente 99).
- `GHSA-fc5q-39xc-vjpf` (`expired_at: 2026-12-17`) — variante lowercase do mesmo advisory.
- `CVE-2026-112366` (`expired_at: 2026-12-17`) — alias CVE usado pelo Trivy para o mesmo advisory.

### 1.2 Reconciliação com `onda-045/pend178-waivers` (`7fca35c9da` / `f10c456848`, APROVADA pelo Agente 09)

- Conforme verificado em `7fca35c9da` e no parecer `.agents/reviews/09-parecer-ONDA-045-WAIVERS-7fca35c-20261201.md`:
  - O advisory `GHSA-FC5Q-39XC-VJPF` / `GHSA-fc5q-39xc-vjpf` (`picomatch`) foi **retirado upstream (withdrawn em 2026-11-18)**, motivo pelo qual `7fca35c9da` zerou integralmente `.trivyignore.yaml` (`vulnerabilities: []`), definiu `allow-ghsas: ''` em `.github/workflows/ci.yml` e `.github/workflows/dependency-review.yml`, atualizou `docs/security/AUDIT_WAIVERS.md` (`Nenhum waiver ativo em 2026-12-01`) e atualizou `tests/unit/security/trivy-pr-gate.test.ts` (`expect(ignoreFile.vulnerabilities).toEqual([])`).
  - **Recomendação objetiva de integração:** `agente/99-res045-waivers-trivy` (`041b3aa349`) comprova e executa com segurança a remoção dos 37 expirados sobre `3ac2307523`, mas na montagem da árvore consolidada final deve prevalecer o estado **`vulnerabilities: []` de `7fca35c9da`** (0 waivers ativos), garantindo paridade total com `allow-ghsas: ''`, `AUDIT_WAIVERS.md` e `trivy-pr-gate.test.ts`.

### 1.3 Achados residuais de `npm audit --package-lock-only --json` em `3ac2307523` (não waivados)

Executado em diretório temporário isolado (sem `npm ci` e sem tocar o repo principal):
- **Raiz (`package-lock.json`):** `status=1`, 14 vulnerabilidades (1 critical, 8 high, 5 moderate):
  - `cross-spawn` (critical `GHSA-ghv9-86vm-4v8m`, `fix=true`)
  - `engine.io` (high `GHSA-v775-f652-7rv6`, `fix=true`)
  - `minimatch` (1 high `GHSA-cf2h-pxjq-68xw`, 2 moderate, `fix=true`)
  - `react-router` (3 high + 3 moderate incluindo `GHSA-mjj8-rxh9-q8f5`, `fix=true`)
  - `ws` (high `GHSA-37g9-w4hg-h9qr`, requer `rxdb@12.7.16` semver-major)
  - `glob` (moderate `GHSA-qxr8-q827-836c`, `fix=true`), `terser` (moderate `GHSA-6jpm-p5cq-9q44`, `fix=true`), `@opentelemetry/instrumentation-http` (moderate `GHSA-3v2p-hm54-8qcq`, requer `@opentelemetry/auto-instrumentations-node` major)
- **`agente-codigo-local/package-lock.json`:** `status=1`, 2 vulnerabilidades (`websocket-driver` critical/high `fix=true`, `ws` high `fix=true`)
- **`landing/package-lock.json`:** `status=0`, 0 vulnerabilidades.

Nenhum dos itens acima foi adicionado a `.trivyignore.yaml` (devem ser remediados via `RES-045-02` / `@ion-95`, já comunicado no board em `#9`).

### 1.4 Validações da branch `agente/99-res045-waivers-trivy` (`041b3aa349`)

- `git diff --name-status 3ac2307523..041b3aa349`: `M .trivyignore.yaml` (exclusivo)
- `git diff --stat 3ac2307523..041b3aa349`: `.trivyignore.yaml | 187 +++++++-----------------------------------------------` (`1 file changed, 24 insertions(+), 163 deletions(-)`)
- `git diff --check 3ac2307523..041b3aa349`: `exit 0`
- Parse YAML + LF direto do blob Git (`git cat-file blob 041b3aa349:.trivyignore.yaml` via Python `yaml.safe_load`): `RAW_BLOB_YAML_LF_OK bytes=2827 CR=0 LF=42` — 3 entradas válidas (`GHSA-FC5Q-39XC-VJPF`, `GHSA-fc5q-39xc-vjpf`, `CVE-2026-112366`, todas `2026-12-17`).
- `gitleaks git --redact --log-opts="3ac2307523..041b3aa349" -v`: `1 commits scanned (~1951 bytes), no leaks found, GITLEAKS_EXIT=0`.

---

## 2. `RES-045-03` — Inspeção Read-Only de `onda-029/security-alerts` e Worktree

Verificado em `onda-029/security-alerts` (`HEAD = 0b31100bb4961e904e28b931584d0edcd71075d0`) e em `D:\Github\Birthub-360-worktrees\onda-029-security-alerts`:

- **Estado da worktree `onda-029-security-alerts`:** `git -C ... status --short --untracked-files=no` retornou **vazio** (limpa) com `HEAD = 0b31100bb4961e904e28b931584d0edcd71075d0`. Os fixes que antes estavam soltos em working tree foram commitados em 3 commits sobre `2f7feeaa2c`:
  1. **`8b9d3050a6` — SSRF `cnpj.ts` (CodeQL `#173/#174`, `js/request-forgery` critical):**
     - Substitui `fetch` direto em `brasilapi.com.br` e `minhareceita.org` por `fetchWithTimeout` com `allowedHosts` estrito (`[BRASILAPI_CNPJ_HOST]` e `[MINHA_RECEITA_CNPJ_HOST]`) e validação `/^\d{14}$/` em `cleanCnpj`, além de adicionar `src/features/prospecting/services/cnpj.service.test.ts`.
     - **Compatibilidade com `3ac2307523`:** `git diff 3ac2307523..8b9d3050a6~1 -- src/features/prospecting/services/cnpj.ts` é vazio (mesmo blob `aa2329345b`) e `src/lib/http.ts` (`6e5afaf0`) existe em `3ac2307523`. **Apto para cherry-pick limpo imediato** (tanto `3ac2307523` quanto `origin/main` ainda possuem o `fetch` vulnerável).
  2. **`a5cd8b9bba` — ReDoS em sanitizers + hash de API key:**
     - `src/features/notifications/templates/sanitizer.ts`: substitui `\b(?:\d[ -]*?){13,19}\b` por `\b\d(?:[ -]*\d){12,18}\b` (linear, elimina backtracking polinomial). **Atenção de integração:** em `3ac2307523`, `sanitizer.ts` foi refatorado (`CREDIT_CARD_CANDIDATE_REGEX` + Luhn; diff de 225 linhas entre os ancestrais), mantendo porém a regex vulnerável `\b(?:\d[ -]*?){13,19}\b`. **Não aplicar `git cherry-pick a5cd8b9bba` diretamente** em `sanitizer.ts` — portar cirurgicamente apenas o padrão `\b\d(?:[ -]*\d){12,18}\b` para `CREDIT_CARD_CANDIDATE_REGEX`.
     - `src/lib/zodSanitizer.ts`: `stripHtmlTags` troca `<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>` e `<style...>` por `<script\b[^>]*>[\s\S]*?<\/script\s*>` e `<style\b[^>]*>[\s\S]*?<\/style\s*>`. Verificado em `3ac2307523`: as duas regexes antigas seguem presentes e o trecho é compatível para port cirúrgico direto.
     - `src/features/api-keys/apiKey.service.ts`: adiciona comentário técnico explicando que `hashKey` usa SHA-256 determinístico para lookup de token aleatório de 32 bytes (`KEY_BYTES`), não senha de usuário (falso positivo de `js/insufficient-password-hash`). Compatível com `3ac2307523`.
  3. **`0b31100bb4` — Dependabot `effect` (`#118`) + `@opentelemetry/instrumentation-http` (`#111/#112`):**
     - Bump `@opentelemetry/auto-instrumentations-node` `^0.79.0 -> ^0.81.2` em `package.json`, override `effect: ^3.22.5` em `pnpm-workspace.yaml` e regeneração de `pnpm-lock.yaml` (`effect@3.22.5`) + `package-lock.json`. Já compartilhado com `@ion-95` para validação em `RES-045-02`.
- **`gitleaks git --redact --log-opts="8b9d3050a6~1..0b31100bb4" -v`:** `3 commits scanned (~78272 bytes), no leaks found, GITLEAKS_ONDA029_EXIT=0`.
- **Pendências humanas inalteradas:** execução das rotações P0/alto `R1–R8` (sem expor valores) e decisão formal de reativar GitHub Code/Secret Scanning ou oficializar `Gitleaks` + `Semgrep` + `Trivy` no CI.

---

## 3. Pacote de Evidências `W-179-01..06` (para Parecer do Agente 09 — SEM Dismiss no GitHub)

Todos os alvos abaixo foram verificados diretamente na árvore `3ac2307523` antes da submissão ao Agente 09:

| ID | Regra CodeQL / Origem | Evidência Técnica Verificada em `3ac2307523` | Escopo Estrito & Exclusões Obrigatórias | Controle Compensatório | Dono & Prazo |
|---|---|---|---|---|---|
| **W-179-01** | `js/insecure-helmet-configuration` — `src/bootstrap/security.ts` (linhas 122–162) | `contentSecurityPolicy` só é `false` quando `env.NODE_ENV !== 'production'` (linha 132). Em `'production'`, aplica CSP explícita (`defaultSrc: ["'self'"]`, `scriptSrc: ["'self'"]`, `objectSrc: ["'none'"]`, `baseUri: ["'self'"]`, `frameSrc`/`formAction` restritos a `'self'` e `https://accounts.google.com`). | Apenas `src/bootstrap/security.ts` na ramificação não-produtiva; não cobre enfraquecimento de diretivas em `production`. | Pipeline/deploy exige `NODE_ENV=production` e testes de headers CSP em boot produtivo. | Agente 99 / 90 · até `2027-02-28` (<=90d) |
| **W-179-02** | `js/path-injection` — `scripts/capture-fase03-evidence.mjs` (linhas 25–39) & `scripts/verify-pillar-cards.mjs` (linhas 25–39) | Servidores HTTP locais efêmeros (`127.0.0.1` / portas `4173` e `4185`) usados apenas por scripts manuais de captura de evidência visual sobre `dist/`. | Exclusivamente os dois scripts sob `scripts/`; qualquer rota HTTP produtiva permanece excluída. | Scripts fora do bundle/runtime de produção e sem exposição de rede externa (recomendação futura: validar `path.resolve` dentro de `distPath`). | Agente 99 / 30 · até `2027-02-28` (<=90d) |
| **W-179-03** | `js/user-controlled-bypass` — subconjunto FP (`src/features/integrations/google/google.routes.ts` linhas 43–51; guardas de input obrigatórios) | `google.routes.ts` valida presença/tipo de `code` e `state` e executa `verifyState(state, organizationId)` antes de `processGoogleCallback`. | **EXCLUSÃO OBRIGATÓRIA:** `src/features/prospecting/outbound/server/routes/integrations.routes.ts` (linhas 350–357: `const effectiveKey = (apiKey \|\| process.env.HUNTER_API_KEY \|\| '').trim()`) é **achado real** (aceita `apiKey` do body) e **não pode** receber dismiss. | Revisão linha-a-linha no painel antes de aplicar dismiss apenas nos FPs confirmados. | Agente 99 / 20 · até `2027-01-31` (<=60d) |
| **W-179-04** | `js/missing-rate-limiting` — `tests/integration/*` (`120` arquivos em `3ac2307523`) | Ocorrências restritas a harnesses/fixtures de teste sob `tests/integration/`, inexistentes no runtime empacotado de produção. | **EXCLUSÃO OBRIGATÓRIA:** todas as rotas reais (`prospecting/outbound/*`, `auth.routes`, `integrations.routes`) permanecem abertas para remediação. | Código de teste não é montado no servidor de produção. | Agente 99 / 22 · até `2027-01-31` (<=60d) |
| **W-179-05** | Secret alert(s) históricos confirmados como fixture/valor de teste | Permite dismiss **exclusivamente** de eventual fixture histórica inativa após conferência visual no painel (ex.: `whsec_*` de teste). | **EXCLUSÃO OBRIGATÓRIA:** `R1` (`google_api_key` em `30385d46dc`) e `R2–R8` (`.env.codespace` em `f0b25e3c3b`) **não** entram neste waiver — exigem rotação humana prévia. | `gitleaks` CI + `.gitleaks.toml` + `.gitleaksignore` ativos; reavaliação após reconciliação no painel. | Agente 99 / Orq. Humano · até reconciliação ou `2027-01-31` |
| **W-179-06** | `js/file-system-race` — `scripts/backup/run-backup-restore-drill.ts` (449 linhas) & `scripts/architecture/verify-file-ownership.ts` (391 linhas) | Scripts CLI operacionais/arquiteturais executados localmente por operador ou pipeline CI, sem superfície de entrada concorrente remota. | Exclusivamente os dois scripts CLI sob `scripts/backup/` e `scripts/architecture/`. | Execução restrita a ambiente autorizado de CI/operador; sem exposição HTTP. | Agente 99 / 90 · até `2027-02-28` (<=90d) |

---

## 4. Verificação de Integridade do Checkout Principal e Próximos Passos

- Nenhuma alteração foi feita em arquivos rastreados do checkout principal `D:\Github\Birthub-360` (único artefato gravado no checkout principal: este relatório `.agents/runs/20261201-agente99-res045-waivers.md`).
- **Pendências fora da alçada técnica do Agente 99 (para decisão do Coordenador / Orquestrador Humano / Agente 09):**
  1. Na integração final, adotar `vulnerabilities: []` de `7fca35c9da` (já aprovado pelo Agente 09) como estado definitivo de `.trivyignore.yaml`, absorvendo o saneamento de `041b3aa349`.
  2. Integrar `8b9d3050a6` (`cnpj.ts` SSRF) via cherry-pick limpo e portar cirurgicamente `a5cd8b9bba` (`sanitizer.ts` mantendo `CREDIT_CARD_CANDIDATE_REGEX` + Luhn, `zodSanitizer.ts` e `apiKey.service.ts`).
  3. Parecer do Agente 09 sobre `W-179-01..06` e execução humana de `R1–R8` + decisão GHAS vs CI (`Gitleaks`/`Semgrep`/`Trivy`).
