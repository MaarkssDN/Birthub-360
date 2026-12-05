# Handoff 00→00 — Triagem Dependabot (72 alertas abertos)

- **Missão**: B360-MISSAO-NEXUS-PRIME-001
- **Data**: 2026-12-04
- **Executor**: triagem somente-leitura (zero mutação, zero install/update)
- **Repo**: `MaarkssDN/Birthub-360` (D:\Github\Birthub-360)
- **Fonte**: `gh api repos/MaarkssDN/Birthub-360/dependabot/alerts?state=open&per_page=100` → **72 alertas confirmados** (1 crítico, 58 high, 13 medium, 0 low)

---

## 1. Sumário executivo

| Severidade | Qtd | Pacotes únicos |
|---|---|---|
| critical | 1 | websocket-driver (#131) |
| high | 58 | tar (×40), react-router (×4), websocket-driver (×5), ws (×3), engine.io (×2), minimatch (×2), dompurify (×2) |
| medium | 13 | minimatch (×4), react-router (×4), dompurify (×2), tar (×2), terser (×2) |

**Fatores estruturais que inflam o número de alertas:**

1. **Dois lockfiles raiz coexistem**: `package-lock.json` (autoritativo — CI usa `npm ci`, ver `.github/workflows/ci.yml:172,492`) e `pnpm-lock.yaml` (**obsoleto**: effect@3.20.0 vs 3.22.5 no npm lock; react-router@7.18.4 vs 7.18.2). Quase todo alerta aparece duplicado (uma vez por lockfile). O `pnpm-lock.yaml` é ignorado por scans (`skip-files: 'pnpm-lock.yaml,...'` em `security-trivy.yml:65`). **Recomendação: remover ou regenerar `pnpm-lock.yaml`/`pnpm-workspace.yaml` → elimina ~35 alertas duplicados de uma vez.**
2. **Terceiro lockfile**: `agente-codigo-local/package-lock.json` (sub-app Vite+Express+Firebase, `ws` direto, `websocket-driver` transitivo via `faye-websocket` ← `@firebase/database`).
3. **`landing/package-lock.json`**: nenhum alerta.

**Versões instaladas relevantes (package-lock.json autoritativo):**
react-router 7.18.2 · react-router-dom 7.18.2 · dompurify 3.4.17 · effect 3.22.5 · ws 8.21.3 · tar 7.5.22 · minimatch 11.0.5 · terser 5.51.2 · engine.io 6.6.11 (via socket.io 4.8.4) · websocket-driver 0.7.5 e ws 8.21.3 (agente-codigo-local).

---

## 2. Tabela completa dos 72 alertas

Classificação: **CRIT-EXP** = crítico explorável · **ALTO-EXP** = alto explorável · **ALTO-TRANS** = alto transitivo/build-time · **MÉDIO** · **BAIXO**.

### CRITICAL (1)

| # | Pacote | Manifest | Relação | Versão vuln→fix | Classificação | Recomendação |
|---|---|---|---|---|---|---|
| 131 | websocket-driver | agente-codigo-local/package-lock.json | transitivo (faye-websocket←@firebase/database) | <0.8.0 → 0.8.0 | **CRIT-EXP** | Corrigir agora: override `"websocket-driver": "^0.8.2"` no package.json de agente-codigo-local (cobre também #130/#132–134/#185). Processa frames WS não-confiáveis. |

### HIGH (58)

| # | Pacote | Manifest | Relação | Vuln→fix | Classificação | Recomendação |
|---|---|---|---|---|---|---|
| 118 | effect | pnpm-lock.yaml | transitivo | ≤3.22.0 → 3.22.1 | **MÉDIO** (falso positivo de lockfile velho: npm lock tem 3.22.5, já corrigido) | Remover/regenerar pnpm-lock.yaml — não requer bump de código. |
| 124/125 | minimatch | pnpm/npm lock | transitivo (dev: @ts-morph, typescript-estree) | 11.0.0–11.0.6 → 11.0.7 | **ALTO-TRANS** | Corrigir via override `minimatch@^11.0.0 → ^11.0.8` (cobre também #122/#123/#139/#165). |
| 126/127 | tar | npm/pnpm lock | transitivo (@capacitor/cli, cacache, node-gyp) | 7.5.22–8.0.0 → 8.0.0 | **ALTO-TRANS** | Corrigir via override `"tar": "^8.0.2"` em branch dedicada + smoke de build/CI (node-gyp/cacache). |
| 129 | ws | agente-codigo-local lock | **direto** (`"ws": "^8.21.3"`) | <8.23.0 → 8.23.0 | **ALTO-EXP** | Corrigir agora: bump para 8.23.0 (PR #566 aberta). DoS por pongs ilimitados — ws é usado server-side no app. |
| 130/132 | websocket-driver | agente lock | transitivo | <0.8.0 → 0.8.0 | **CRIT-EXP** (mesma correção do #131) | idem #131. |
| 133/134 | websocket-driver | agente lock | transitivo | <0.8.1 → 0.8.1 | **CRIT-EXP** | idem #131 (0.8.2 cobre). |
| 135/136 | react-router | package-lock.json | transitivo* | <7.18.5 → 7.18.5 | **ALTO-EXP** | Bump react-router + react-router-dom para ≥7.18.5 (dep direta `>=7.18.0`, usada em ~80 arquivos de src/). |
| 137 | engine.io | package-lock.json | transitivo (socket.io) | <6.6.12 → 6.6.12 | **ALTO-TRANS** | Bump socket.io/engine.io → 6.6.13 (PR #563 aberta). Uso server-side de socket.io não confirmado em src/ (só socket.io-client no LiveSupervisor) — rebaixar p/ médio se confirmado desuso. |
| 140 | ws | package-lock.json | transitivo (via socket.io/engine.io) | <8.23.0 → 8.23.0 | **ALTO-TRANS** | Override `"ws": "^8.23.0"` ou bump da cadeia socket.io. Em src/ só `import type` (TwilioProvider/StreamingEngine) — exposição runtime baixa. |
| 142 | react-router | package-lock.json | transitivo* | <7.18.3 → 7.18.3 | **ALTO-EXP** | Coberto pelo bump ≥7.18.5. |
| 144–160, 186/187 (tar, package-lock) | tar | package-lock.json | transitivo (build-time) | <8.0.0/8.0.2 → 8.0.x | **ALTO-TRANS** | Override tar@^8.0.2 (1 correção fecha ~19 alertas npm + ~19 pnpm). |
| 161/162 | react-router | pnpm-lock.yaml | transitivo* | <7.18.5 → 7.18.5 | **ALTO-EXP** | Bump ≥7.18.5 + regenerar/remover pnpm-lock. |
| 163 | engine.io | pnpm-lock.yaml | transitivo | <6.6.12 → 6.6.12 | **ALTO-TRANS** | Idem #137. |
| 166 | ws | pnpm-lock.yaml | transitivo | <8.23.0 → 8.23.0 | **ALTO-TRANS** | Idem #140. |
| 168–184, 190/191 (tar, pnpm-lock) | tar | pnpm-lock.yaml | transitivo | idem | **ALTO-TRANS** | Remover pnpm-lock ou mesmo override. |
| 185 | websocket-driver | agente lock | transitivo | <0.8.2 → 0.8.2 | **CRIT-EXP** | idem #131. |
| 189/193 | dompurify | npm/pnpm lock | **direto** (`"dompurify": "^3.4.17"` dep + override) | <3.5.0 → 3.5.0 | **MÉDIO** | Bump para ^3.5.0 — **atenção: dep parece não utilizada** (nenhum import em src/, chrome-extension, agente-codigo-local). Confirmar uso ou remover a dep; se remover, zera 4 alertas. |

\* Dependabot marca react-router como "transitive" porque a faixa no package.json é `>=7.18.0`, mas é dependência **direta** (dependencies) e runtime.

### MEDIUM (13)

| # | Pacote | Manifest | Relação | Vuln→fix | Classificação | Recomendação |
|---|---|---|---|---|---|---|
| 119 | react-router | package-lock.json | transitivo* | <7.18.4 → 7.18.4 | **ALTO-EXP** | Coberto por ≥7.18.5. |
| 122/123 | minimatch | npm/pnpm lock | transitivo | →11.0.8 | **MÉDIO** | Override ^11.0.8. |
| 128 | react-router | package-lock.json | transitivo* | <7.18.3 → 7.18.3 | **ALTO-EXP** | Coberto por ≥7.18.5. |
| 139 | minimatch | package-lock.json | transitivo | →11.0.8 | **MÉDIO** | Override ^11.0.8. |
| 141 | react-router | package-lock.json | transitivo* | <7.18.3 → 7.18.3 | **ALTO-EXP** | Coberto por ≥7.18.5. |
| 143/167 | terser | npm/pnpm lock | transitivo (build, vite) | <5.51.3 → 5.51.3 | **MÉDIO** | PR #564 aberta (5.51.4) — merge após gates. |
| 157/181 | tar | npm/pnpm lock | transitivo | <8.0.0 → 8.0.0 | **ALTO-TRANS** | Override tar@^8.0.2. |
| 165 | minimatch | pnpm-lock.yaml | transitivo | →11.0.8 | **MÉDIO** | Override ^11.0.8. |
| 188/192 | dompurify | npm/pnpm lock | direto | <3.4.18 → 3.4.18 | **MÉDIO** | Coberto por bump 3.5.0 (ou remoção da dep). |

---

## 3. Verificação nominal dos alertas citados

| Alerta | Pacote | Estado real |
|---|---|---|
| **#131** | websocket-driver (critical) | **ABERTO — real.** 0.7.5 instalado em `agente-codigo-local` via `faye-websocket@0.11.4` ← `@firebase/database`. Correção: override `^0.8.2`. |
| **#119** | react-router (medium) | **ABERTO — real.** Instalado 7.18.2 (npm lock) / 7.18.4 (pnpm lock); fix 7.18.4/7.18.5. |
| **#118** | effect (high) | **ABERTO mas provavelmente falso positivo**: só afeta `pnpm-lock.yaml` (effect@3.20.0 obsoleto). `package-lock.json` tem effect@3.22.5 ≥ patch 3.22.1. Resolver removendo/regenerando pnpm-lock. |
| **#112 / #111** | @opentelemetry/instrumentation-http | **FIXED** (confirmado via API: state=fixed, ambos manifests). Sem ação. |

---

## 4. PRs Dependabot abertas

| PR | Título | Alvo | Checks |
|---|---|---|---|
| #566 | bump ws 8.21.3→8.23.0 em /agente-codigo-local | fecha #129 | **TODOS os checks FAIL** (secret scan, validate-agent-rules, CodeQL, Dependency Review, SBOM, Semgrep, Trivy gate, SonarQube, Visual Regression, build) |
| #564 | bump terser 5.51.2→5.51.4 | fecha #143/#167 | **TODOS FAIL** (mesmo padrão) |
| #563 | bump engine.io 6.6.11→6.6.13 | fecha #137/#163 | **TODOS FAIL** |
| #553 | bump @hookform/resolvers 5.4.0→7.0.9 | (fora do escopo dos 72) | **TODOS FAIL** |

**⚠️ Bloqueio sistêmico**: 100% dos checks falham em todas as PRs Dependabot — inclusive checks que não dependem do diff (secret scan, validate-agent-rules, build falha em 4s). Indica CI quebrado repo-wide (provável falha de baseline/segredos em PRs de bot). **Nenhuma PR Dependabot é mergeável até o pipeline ser diagnosticado** — recomendo ao Coordenador abrir missão para o Squad 90 investigar por que `secret scan` e `validate-agent-rules` falham em PRs `dependabot[bot]`.

**Lacunas de cobertura Dependabot**: não há PRs para react-router, dompurify, tar, minimatch, websocket-driver, effect ou ws raiz — todos exigem overrides manuais ou bumps diretos.

---

## 5. Top-10 prioridade de correção

| # | Ação | Alertas fechados | Esforço |
|---|---|---|---|
| 1 | Override/bump `websocket-driver@^0.8.2` em agente-codigo-local | #131,130,132,133,134,185 (6) | Baixo |
| 2 | Bump `react-router`+`react-router-dom` → ≥7.18.5 | #119,128,135,136,141,142,161,162 (8) | Médio (testar rotas) |
| 3 | Bump `ws`→8.23.0 (agente-codigo-local, PR #566) + override ws@^8.23.0 na raiz | #129,140,166 (3) | Baixo |
| 4 | Override `tar@^8.0.2` + smoke build | ~40 alertas tar | Médio (risco compat node-gyp/cacache/@capacitor) |
| 5 | Remover/regenerar `pnpm-lock.yaml` (e pnpm-workspace se sem uso) | ~35 duplicatas incl. #118 | Baixo |
| 6 | Override `minimatch@^11.0.8` (atenção aos overrides aninhados existentes p/ @ts-morph e typescript-estree) | #122–125,139,165 (6) | Baixo |
| 7 | Bump `dompurify`→^3.5.0 **ou remover dep se confirmada morta** | #188,189,192,193 (4) | Baixo |
| 8 | Bump socket.io/engine.io→6.6.13 (PR #563) | #137,163 (2) | Baixo |
| 9 | Merge PR #564 (terser 5.51.4) | #143,167 (2) | Baixo (após CI) |
| 10 | Investigar/falhar CI de PRs Dependabot (secret scan, validate-agent-rules) — desbloqueia merges | — | Médio |

## 6. Riscos e ressalvas

- **pnpm-lock.yaml obsoleto é a maior alavanca**: ~metade dos 72 alertas são duplicatas dele. Confirmar com o time se pnpm ainda é usado (há `pnpm-workspace.yaml` na raiz); se não, deletar ambos.
- **tar@8 é breaking-ish**: node-gyp e cacache pedem `^7.x`; override para 8.0.2 pode quebrar builds nativos — testar `npm ci` + build + `prisma generate` em branch.
- **dompurify**: dep direta declarada mas sem imports encontrados — provável dependência morta; decisão de remoção pertence ao dono do package.json (Squad 20/21).
- **socket.io server**: só `socket.io-client` foi encontrado em uso (LiveSupervisor.tsx); se o server `socket.io` não for instanciado, engine.io/ws transitivos têm exposição real muito menor — confirmar antes de priorizar.
- **CI de PRs Dependabot 100% vermelho**: não é problema dos bumps; é falha sistêmica dos gates. Sem isso, nenhuma correção via PR será mergeável.
- Escopo `development` vs `runtime`: apenas terser (#143/#167) é development no npm lock; o resto é runtime — porém a maioria runtime é build-tooling transitivo (tar, minimatch, engine.io) sem parsing de input não-confiável em produção.

**Handoff sugerido**: correções de override/bump → Squad 20 (Ciro/Hugo) + Squad 90 para destravar CI de Dependabot; remoção do pnpm-lock → decisão do Coordenador.
