# Relatório Técnico — Agente 95 (Íon) · RES-045-02 (Alertas Dependabot & `npm audit`)

- **Data:** 2026-12-01 (consolidado pós-retomada em 2026-12-03)
- **Agente:** `95 — Íon` (Observabilidade, Métricas, OpenTelemetry & Análise de Dependências)
- **Coordenação:** `00 — Astra` / `@coordinator`
- **Base inspecionada:** `3ac2307523c9bbec2e9261d72c6e430536365f3e` (`onda-036/saneado-candidata-20261129`) e `origin/main` (`9dbb4445c96c4f2a338180ac75942f8e2f0c5e58`)
- **Branch aditiva entregue:** `agente/95-res045-dependabot-remediation` @ `28a1898c45d19e28f4c5fdbb3908137c629d2c61` (criada via Git plumbing com `GIT_INDEX_FILE` temporário, **sem alterar** o checkout principal `D:\Github\Birthub-360`, worktrees ou branches existentes, e **sem** `npm ci` em `D:`).
- **Escopo de arquivos alterados na branch:** `package.json`, `package-lock.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml` (todos com EOL `LF`, `CR=0`).

> **Nota de governança (`AGENTS.md` §15):** Alterações em `package.json` e lockfiles exigem aprovação explícita de `00 — Astra` e do Orquestrador Humano antes de qualquer merge, além de parecer independente do Agente `09 — Silas` e execução dos gates completos em runner de CI limpo (`npm ci` + `tsc` + `lint` + `format:check` + `test:unit` + `build`).

---

## 1. Diagnóstico Inicial (`3ac2307523` vs `origin/main` `9dbb4445c9` vs GitHub API)

Consulta realizada em `gh api repos/MaarkssDN/Birthub-360/dependabot/alerts?state=open`:

| Alerta Dependabot | Severidade | Pacote / Manifesto (GitHub) | Advisory / Faixa Vulnerável | `3ac2307523` (`package-lock.json` / `pnpm-lock.yaml`) | `origin/main` (`9dbb4445c9`) |
|---|---|---|---|---|---|
| **#118** | **high** | `effect` (`pnpm-lock.yaml`) | `GHSA-7589-6fvf-x4pw` (`CVE-2026-121707`) — ReDoS em `Schema.TemplateLiteral`, `<= 3.22.0` (patch `3.22.1`) | `3.22.5` (npm) / **`3.20.0` (pnpm)** | `3.22.5` (npm) / **`3.20.0` (pnpm)** |
| **#119** | **medium** | `react-router` (`package-lock.json`) | `GHSA-mjj8-rxh9-q8f5` (`CVE-2026-139994`) — XSS via `escapeHtml` em meta refresh, `>= 7.11.0, < 7.18.4` (patch `7.18.4`) | **`7.18.2` (npm)** / `7.18.4` (pnpm) | **`7.18.2` (npm)** / `7.18.4` (pnpm) |
| **#112** | **medium** | `@opentelemetry/instrumentation-http` (`pnpm-lock.yaml`, dev) | `GHSA-3v2p-hm54-8qcq` (`CVE-2026-128080`) — exposição/log de info sensível, `>= 0.204.0, < 0.222.0` (patch `0.222.0`) | **`0.221.0` (pnpm)** | **`0.221.0` (pnpm)** |
| **#111** | **medium** | `@opentelemetry/instrumentation-http` (`package-lock.json`, dev) | `GHSA-3v2p-hm54-8qcq` (`CVE-2026-128080`) — `>= 0.204.0, < 0.222.0` (patch `0.222.0`) | **`0.221.0` (npm)** | **`0.221.0` (npm)** |
| **#120 / #121** | **medium** | `glob` (`package-lock.json` e `pnpm-lock.yaml`) | `GHSA-qxr8-q827-836c` (`CVE-2026-137196`) — `ignore` sem `braceExpandMax`, `>= 13.0.5, <= 14.0.5` (patch `14.0.6`) | **`14.0.4` (npm & pnpm)** | **`14.0.4` (npm & pnpm)** |

### Achados complementares no `npm audit --json` sobre a base `3ac2307523` (executado em diretório temporário isolado em `C:`):
Total reportado na raiz em `3ac2307523`: **14 vulnerabilidades** (**1 critical, 8 high, 5 moderate**):
- `cross-spawn` **critical** (`GHSA-ghv9-86vm-4v8m`, `7.0.0 - 7.0.6`, instalado `7.0.6` via `@ai-sdk/mcp`, `eslint`, `execa`, `foreground-child`, `dotenv-cli`, `cross-env`, `@ionic/utils-subprocess`) — `fixAvailable: true` (`^7.1.2`).
- `engine.io` **high** (`GHSA-v775-f652-7rv6`, `<= 6.6.12`, instalado `6.6.11` via `socket.io ~6.6.0`) + transitivo `ws` — `fixAvailable: true` (`^6.6.13`).
- `ws` **high** (`GHSA-37g9-w4hg-h9qr`, `8.0.0 - 8.22.2`, instalado `8.21.x` em `engine.io`, `rxdb`, `socket.io-adapter`, etc.) — patch em `8.23.0` (`latest: 8.23.1`).
- `react-router` / `react-router-dom` (**high** `GHSA-2rq8-3rm6-2w8f`, `GHSA-qhgm-jj2j-75wj`, `GHSA-x8j4-g9rr-8j87` e **moderate** `GHSA-mjj8-rxh9-q8f5`, `GHSA-7m2v-44vx-v55w`, `GHSA-8wpx-2pj4-ggvx`, `< 7.18.5`) — `7.18.2` instalado; patch completo em `7.18.7`.
- `minimatch` **high/moderate** (`GHSA-cf2h-pxjq-68xw`, `GHSA-c859-jr93-m5j4`, `GHSA-hqmv-qgp3-jx75`, `<= 11.0.7`) — `11.0.5` em `glob`/`@ts-morph/common`/`@typescript-eslint/typescript-estree`; patch em `11.0.10`.
- `glob` **moderate** (`GHSA-qxr8-q827-836c`, `<= 14.0.5`, instalado `14.0.4`) — patch em `14.0.7` (também aberto no Dependabot como `#120`/`#121`).
- `terser` **moderate** (`GHSA-6jpm-p5cq-9q44`, `< 5.51.3`, via `@rollup/plugin-terser`) — patch em `5.51.4`.
- `@opentelemetry/instrumentation-http` / `@opentelemetry/auto-instrumentations-node` **moderate** (`GHSA-3v2p-hm54-8qcq`).

> **Subpacotes auxiliares:** `landing/package-lock.json` apresentou `0` vulnerabilidades no `npm audit`; `agente-codigo-local/package-lock.json` apresentou `2` achados próprios (`websocket-driver <=0.8.1` critical e `ws 8.0.0-8.22.2` high), sem relação com os 4 alertas Dependabot do `RES-045-02` e deixado intocado para não extrapolar o escopo.

---

## 2. Análise de Causa Raiz e Compatibilidade Técnica

### 2.1 `#118 high` — `effect` (`GHSA-7589-6fvf-x4pw`)
- **Causa raiz da divergência:** O PR `#465`/`#469` adicionou `"effect": "^3.22.5"` em `package.json -> overrides` (resolvendo `3.22.5` em `package-lock.json`), porém `pnpm` **não lê** o campo `overrides` de `package.json`, lendo apenas `pnpm-workspace.yaml -> overrides`. Como `pnpm-workspace.yaml` não tinha `effect: ^3.22.5` (apenas `@prisma/config -> 3.20.0`), `pnpm-lock.yaml` permaneceu preso em `effect@3.20.0`.
- **Impacto em `src/`:** Nenhum import direto de `effect` em `src/` (`git grep` = 0 ocorrências); uso exclusivamente transitivo via `@prisma/config`.
- **Correção:** Espelhar `effect: ^3.22.5` em `pnpm-workspace.yaml` e regenerar `pnpm-lock.yaml` com `pnpm install --lockfile-only --ignore-scripts` em diretório temporário (`pnpm v12.25.1` disponível via `npx --yes pnpm`).

### 2.2 `#119 medium` — `react-router` (`GHSA-mjj8-rxh9-q8f5` + achados `7.18.x < 7.18.5`)
- **Estado na base:** `package.json` tem `react-router-dom: ^7.18.1` e `overrides.react-router: ">=7.18.0"`, resolvendo `7.18.2` no `package-lock.json` (vulnerável a `#119` `< 7.18.4` e a 2 advisories High `< 7.18.5`) e `7.18.4` no `pnpm-lock.yaml` (ainda `< 7.18.5`).
- **Impacto em `src/`:** Uso padrão de SPA (`BrowserRouter`, `Routes`, `Route`, `Navigate`, `Link`, `useNavigate`, `useLocation`, `useParams`, `useSearchParams`, `SetURLSearchParams`) sem uso de SSR `Meta` refresh.
- **Versão segura mínima e recomendada:** `7.18.4` fecha `#119`; **`7.18.7`** (`version-7` tag no npm, patch na mesma minor `7.18.x`) fecha `#119` **e** todos os 6 advisories do `react-router` no `npm audit` sem salto de major (`react-router@8.x` não é aplicado).

### 2.3 `#111 / #112 medium` — `@opentelemetry/instrumentation-http` (`GHSA-3v2p-hm54-8qcq`)
- **Estado na base (`3ac2307523`):**
  - `dependencies`: `@opentelemetry/api: ^1.9.1`, `@opentelemetry/exporter-metrics-otlp-http: ^0.220.0`, `@opentelemetry/sdk-node: ^0.223.0`
  - `devDependencies`: `@opentelemetry/auto-instrumentations-node: ^0.79.0`, `@opentelemetry/exporter-trace-otlp-http: ^0.222.0`
  - Lockfiles travavam `@opentelemetry/auto-instrumentations-node@0.79.0`, que exige `@opentelemetry/instrumentation-http@^0.221.0` e `@opentelemetry/sdk-node@^0.221.0`, mantendo `0.221.0` (vulnerável a `< 0.222.0`).
- **Análise de compatibilidade (sem breaking jump para `0.300+`):**
  - O `npm audit` sugere por padrão `0.83.1` (`@opentelemetry/auto-instrumentations-node@0.82.0+`), que puxa a linha **`0.300.0`/`0.301.2`** (`@opentelemetry/core` `3.x`, `@opentelemetry/api` `^1.10.0`, `engines.node >= 22.15.0`). Esse salto envolve mudança de linha major experimental (`0.22x` → `0.30x`).
  - Entretanto, na própria linha **`0.22x`** (`@opentelemetry/core@2.12.1`, `@opentelemetry/api@^1.3.0`/`^1.4.1`, `engines.node ^18.19.0 || >=20.6.0`), o registry npm mantém a tag `latest-2: 0.223.2` e **`@opentelemetry/auto-instrumentations-node@0.81.2`**, cujas dependências são:
    - `@opentelemetry/instrumentation-http`: `^0.223.0` → resolve **`0.223.2`** (`>= 0.222.0`, fecha `#111` e `#112` sem breaking change).
    - `@opentelemetry/sdk-node`: `^0.223.0` → alinha em **`0.223.2`**.
    - `@opentelemetry/instrumentation`: `^0.223.0` → alinha em **`0.223.2`**.
- **Compatibilidade com `src/lib/telemetry/**` e demais módulos OTel:**
  - Inspecionados `src/lib/telemetry/otel.ts`, `src/lib/telemetry/routeCardinalityNormalizer.ts`, `src/lib/tracing.ts`, `src/lib/observability/telemetry.ts`, `src/lib/voice-runtime/otel.ts`, `src/lib/voice-hub/lib/logger.ts`, `src/lib/ai/finops/tokenQuota.service.ts`, `src/shared/middlewares/observability.ts`, `src/shared/middlewares/httpMetrics.ts` e `src/types/modules.d.ts`:
    - `NodeSDK`, `getNodeAutoInstrumentations`, `OTLPTraceExporter`, `OTLPMetricExporter`, `PeriodicExportingMetricReader`, `resourceFromAttributes`, `ATTR_SERVICE_NAME`, `ATTR_SERVICE_VERSION`, `@opentelemetry/api` (`1.9.1`) e `@opentelemetry/api-logs` preservam integralmente suas APIs entre `0.221.0` e `0.223.2` (inclusive as opções explícitas de `getNodeAutoInstrumentations` para `fs`, `dns`, `express`, `http`, `redis`, `pg` em `src/lib/telemetry/otel.ts`).
    - Alinhando também `@opentelemetry/exporter-metrics-otlp-http`, `@opentelemetry/exporter-trace-otlp-http` e `@opentelemetry/sdk-node` para `^0.223.2`, elimina-se a fragmentação de subcópias `0.220.0`/`0.221.0` dentro de `node_modules/@opentelemetry/*` (confirmado em `package-lock.json`: todas as instâncias de `instrumentation-http`, `sdk-node`, `exporter-metrics-otlp-http` e `exporter-trace-otlp-http` ficam unificadas em **`0.223.2`**).

> **Observação de contexto (commit histórico local `0b31100bb4`):** A branch local `onda-029/security-alerts` (apontada por `@vito-99` no board #9) já havia validado essa mesma estratégia de `auto-instrumentations-node ^0.81.2` + `effect ^3.22.5` em `pnpm-workspace.yaml`, porém **não** tratava `#119` (`react-router`), `#120/#121` (`glob`) nem os achados de `npm audit` (`cross-spawn`, `engine.io`, `ws`, `minimatch`, `terser`), nem alinhava os demais pacotes OTel em `0.223.2`. A branch entregue agora (`agente/95-res045-dependabot-remediation`) parte limpa de `3ac2307523` e resolve o conjunto completo.

---

## 3. Alterações Aplicadas na Branch `agente/95-res045-dependabot-remediation` (`28a1898c45`)

Todos os comandos de geração ocorreram em diretório temporário isolado em `C:\Users\Marcelo\AppData\Local\Temp\...` respeitando `.npmrc` (`legacy-peer-deps=true`, necessário pelo peer estrito de `@types/pg` no `mem0ai`) e `--ignore-scripts`.

### 3.1 `package.json` & `pnpm-workspace.yaml`
- **Dependências diretas (`package.json`):**
  - `react-router-dom`: `^7.18.1` → `^7.18.7`
  - `@opentelemetry/auto-instrumentations-node` (dev): `^0.79.0` → `^0.81.2`
  - `@opentelemetry/exporter-trace-otlp-http` (dev): `^0.222.0` → `^0.223.2`
  - `@opentelemetry/exporter-metrics-otlp-http`: `^0.220.0` → `^0.223.2`
  - `@opentelemetry/sdk-node`: `^0.223.0` → `^0.223.2`
  - `glob` (dev): `^14.0.4` → `^14.0.7`
- **`overrides` espelhados em `package.json` e `pnpm-workspace.yaml`:**
  - `effect`: `^3.22.5` (espelhado em `pnpm-workspace.yaml`, onde faltava)
  - `react-router`: `>=7.18.0` → `^7.18.7`
  - `glob` (para `@joshwooding/vite-plugin-react-docgen-typescript`, `cacache`, `rimraf@>=5.0.0`, `archiver-utils@>=5.0.0`, `workbox-build`): `^14.0.4` → `^14.0.7`
  - `minimatch` (`minimatch@^11.0.0`, `@ts-morph/common`, `@typescript-eslint/typescript-estree`): `^11.0.5` → `^11.0.10` (preservando `brace-expansion: ^5.0.12`)
  - `cross-spawn`: `^7.1.2`
  - `engine.io`: `^6.6.13`
  - `ws`: `^8.23.1`
  - `terser`: `^5.51.4`

### 3.2 Versões Verificadas nos Blobs Commitados (`28a1898c45d19e28f4c5fdbb3908137c629d2c61`)

| Pacote | `package-lock.json` (`28a1898c45`) | `pnpm-lock.yaml` (`28a1898c45`) | Alerta(s) Sanado(s) |
|---|---|---|---|
| `effect` | `3.22.5` | `3.22.5` | Dependabot **#118** (high) |
| `react-router` / `react-router-dom` | `7.18.7` / `7.18.7` | `7.18.7` / `7.18.7` | Dependabot **#119** (medium) + 5 achados `npm audit` |
| `@opentelemetry/instrumentation-http` | `0.223.2` (todas as ocorrências) | `0.223.2` | Dependabot **#111** & **#112** (medium) |
| `@opentelemetry/auto-instrumentations-node` | `0.81.2` | `0.81.2` | Cadeia OTel alinhada na linha `0.22x` |
| `@opentelemetry/sdk-node` | `0.223.2` | `0.223.2` | Cadeia OTel alinhada na linha `0.22x` |
| `@opentelemetry/exporter-metrics-otlp-http` | `0.223.2` | `0.223.2` | Cadeia OTel alinhada na linha `0.22x` |
| `@opentelemetry/exporter-trace-otlp-http` | `0.223.2` | `0.223.2` | Cadeia OTel alinhada na linha `0.22x` |
| `glob` | `14.0.7` (raiz; `7.2.3` em subárvore legacy `archiver-utils`/`fstream`/`zip-stream`) | `14.0.7` / `7.2.3` | Dependabot **#120** & **#121** (medium) |
| `cross-spawn` | `7.1.2` | `7.1.2` | `npm audit` **critical** (`GHSA-ghv9-86vm-4v8m`) |
| `engine.io` | `6.6.13` | `6.6.13` | `npm audit` **high** (`GHSA-v775-f652-7rv6`) |
| `ws` | `8.23.1` | `8.23.1` | `npm audit` **high** (`GHSA-37g9-w4hg-h9qr`) |
| `minimatch` | `11.0.10` / `5.1.9` / `3.1.5` | `11.0.10` / `5.1.9` / `3.1.5` | `npm audit` **high/moderate** |
| `terser` | `5.51.4` | `5.51.4` | `npm audit` **moderate** (`GHSA-6jpm-p5cq-9q44`) |

---

## 4. Evidências de Validação Executadas

1. **EOL & Integridade Estrutural (JSON/YAML):**
   - `package.json`: `14852` bytes, `CR=0`, `JSON.parse` OK.
   - `package-lock.json`: `1137906` bytes, `CR=0`, `JSON.parse` OK.
   - `pnpm-workspace.yaml`: `1925` bytes, `CR=0`, `yaml.safe_load` (PyYAML) OK.
   - `pnpm-lock.yaml`: `798352` bytes, `CR=0`, `yaml.safe_load` (PyYAML) OK; `pnpm install --lockfile-only --ignore-scripts` OK (`lockfileVersion: '9.0'`, `✓ Lockfile passes supply-chain policies`).
   - Observação de CI: `biome.json` (`3ac2307523`) aplica `format`/`lint` apenas sobre `["src/**", "server/**", "scripts/**"]` (`format:check = biome format src`, `lint:ci = biome lint src`).
2. **Auditoria de Vulnerabilidades:**
   - `npm audit --json` (após `npm install --package-lock-only --ignore-scripts` no temp dir com `.npmrc`): **`EXIT 0` — `{"info":0,"low":0,"moderate":0,"high":0,"critical":0,"total":0}`**.
   - `npx --yes pnpm audit --json`: **`EXIT 0` — `{"info":0,"low":0,"moderate":0,"high":0,"critical":0}`**.
3. **Secret Scanning:**
   - `gitleaks git --redact --log-opts="3ac2307523c9bbec2e9261d72c6e430536365f3e..28a1898c45d19e28f4c5fdbb3908137c629d2c61"`: **`EXIT 0` — `1 commits scanned (~143.79 KB), no leaks found`**.
4. **Integridade do Working Tree Principal:**
   - Nenhuma alteração foi feita no working tree principal `D:\Github\Birthub-360` além da gravação deste relatório em `.agents/runs/20261201-agente95-res045-dependabot.md`; nenhum `npm ci` executado em `D:`; nenhum push/merge/exclusão executado.

---

## 5. Plano Obrigatório de Validação em CI / Ambiente Limpo (Antes do Merge)

Como não foi executado `npm ci` em `D:` (por regra da missão), ao integrar `agente/95-res045-dependabot-remediation` (`28a1898c45d19e28f4c5fdbb3908137c629d2c61`) após aprovação de `00 — Astra` + Orquestrador Humano + `09 — Silas`, executar no runner limpo de CI (ou worktree limpa):

```bash
npm ci --ignore-scripts=false
npm run security:audit-waivers
npm run typecheck
npm run lint:ci
npm run format:check
npm run test:unit
npm run build
```

E, para verificação pós-merge dos alertas Dependabot no GitHub:
```bash
gh api repos/MaarkssDN/Birthub-360/dependabot/alerts?state=open
```
Expectativa pós-merge na branch padrão: fechamento automático dos alertas `#111`, `#112`, `#118`, `#119`, `#120` e `#121`.

### Follow-up separado (fora de `RES-045-02`)
- `agente-codigo-local/package-lock.json` mantém `websocket-driver <=0.8.1` (critical) e `ws 8.0.0-8.22.2` (high) detectados via `npm audit` local; recomenda-se abrir missão própria para o proprietário de `agente-codigo-local/`.
- Futuro salto para OpenTelemetry JS `0.300+` (`@opentelemetry/auto-instrumentations-node@0.83.x`, `@opentelemetry/core@3.x`, `engines.node >= 22.15.0`) deve ser planejado como onda dedicada de major upgrade com testes de integração em `src/lib/telemetry/otel.ts` e `src/lib/tracing.ts`, pois não é necessário para sanar `#111/#112`.
