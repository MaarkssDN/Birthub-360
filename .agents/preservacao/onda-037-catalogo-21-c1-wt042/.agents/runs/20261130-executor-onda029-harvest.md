# RUN — EXECUTOR · HARVEST ONDA-029 (commitar trabalho não commitado em risco de perda)

```
Data: 2026-11-30 · MISSÃO_ID: B360-ONDA029-HARVEST-20261130
Worktree: D:\Github\Birthub-360-worktrees\onda-029-security-alerts
Branch: onda-029/security-alerts (HEAD anterior: 8b9d3050a6)
Origem: .agents/handoffs/99-para-00-pend179-triagem-e-waivers.md (item "Remediação refém de working tree") + triagem PEND-179
```

## 1. SHAs criados

| SHA | Tipo | Escopo |
|---|---|---|
| `a5cd8b9bba` | `fix(security)` | src/features/api-keys/apiKey.service.ts, src/features/notifications/templates/sanitizer.ts, src/lib/zodSanitizer.ts |
| `0b31100bb4` | `chore(deps)` | package.json, package-lock.json, pnpm-lock.yaml, pnpm-workspace.yaml |

Working tree limpa após os commits (`git status --porcelain` vazio). Nenhum push/merge executado.

## 2. O que cada arquivo faz (revisão dos diffs)

### Fix de segurança real — commit `a5cd8b9bba`

- **`src/features/notifications/templates/sanitizer.ts`** — `CREDIT_CARD_REGEX`: troca `\b(?:\d[ -]*?){13,19}\b` (quantificador preguiçoso dentro de repetição limitada → backtracking polinomial, CodeQL `js/polynomial-redos`) por `\b\d(?:[ -]*\d){12,18}\b` — determinístico, mesma linguagem aceita (13–19 dígitos com separadores espaço/hífen). **Fix ReDoS real.**
- **`src/lib/zodSanitizer.ts`** — `stripHtmlTags`: regexes de `<script>`/`<style>` com lookahead negativo aninhado (`[^<]*(?:(?!<\/script>)<[^<]*)*`) substituídas por `<script\b[^>]*>[\s\S]*?<\/script\s*>` — matching linear. **Fix ReDoS real.**
- **`src/features/api-keys/apiKey.service.ts`** — somente comentário novo sobre `hashKey` (SHA-256 sem salt): documenta falso positivo do CodeQL `js/insufficient-password-hash` — a chave é token de 32 bytes aleatórios (alta entropia), lookup determinístico por hash é a prática correta. **Documentação/anti-FP, não mudança de comportamento.**

### Dependências — commit `0b31100bb4`

- **`package.json`** — `@opentelemetry/auto-instrumentations-node` `^0.79.0 → ^0.81.2` (devDependency). Versão legítima (npm registry), remedia os 2 alertas Dependabot medium de `@opentelemetry/instrumentation-http` (<0.222.0 → 0.223.2 via dependências do auto-instrumentations).
- **`pnpm-workspace.yaml`** — novo override `effect: ^3.22.5`. Força effect ≥3.22.5 em todo o grafo pnpm — remedia `effect@3.20.0` residual do pnpm-lock (GHSA-7589-6fvf-x4pw, high). `effect` já era dependência direta `^3.22.5` em package.json; o override alinha o lockfile.
- **`pnpm-lock.yaml`** — regenerado. Estava **stale**: não continha deps Capacitor (`@capacitor-community/speech-recognition`, `@capacitor/filesystem`, `@capacitor/share`, `@capacitor/synapse`) já presentes em package.json no HEAD. Agora sincronizado + `effect@3.22.5` + otel 0.223.x. Nenhum downgrade detectado.
- **`package-lock.json`** — sincronizado com o bump do otel (0.79.0→0.81.2 e cadeia instrumentation-*).

Classificação: **nenhum diff era downgrade/estranho** — todos legítimos e coerentes com o plano R9 do handoff do Vito (Dependabot: effect high residual pnpm-lock + 2× instrumentation-http medium).

## 3. Verificações executadas

| Verificação | Resultado |
|---|---|
| Revisão `git diff` arquivo a arquivo | 7 arquivos (não 8): os listados; sem untracked relevantes |
| `vitest run -c vitest.unit.config.ts tests/unit/lib/zodSanitizer.test.ts tests/unit/features/voice-hub/onda3VoiceSquad60.test.ts` | **10/10 PASS** (2 arquivos) |
| `biome check` nos 3 arquivos src | limpo, sem fixes |
| `tsc --noEmit` (projeto) | centenas de erros **pré-existentes/ambientais** (declarações ausentes de `@prisma/client`, `bullmq`, `better-auth` — repo não passa tsc limpo); **1 erro no escopo**: `apiKey.service.ts(78,20) Parameter 'row' implicitly has an 'any'` — consequência das mesmas declarações Prisma ausentes, em código não tocado pelo diff (diff só adicionou comentário). Não introduzido por este harvest. |
| Sanity dos bumps | effect 3.20.0→3.22.5 (↑, fix GHSA), otel 0.79.0→0.81.2 (↑, dev-only), instrumentation-http →0.223.2 (≥0.222.0 exigido) |

### Provisionamento de node_modules
A worktree já tinha `node_modules` (npm install de 29/11), porém **stale/incompleto** vs. o package-lock (faltava `@jridgewell/sourcemap-codec` etc. — vitest falhava no startup). Executado `npm install --no-audit --no-fund` na worktree (adicionou 302, removeu 4, alterou 423 pacotes; postinstall `prisma generate` OK — Prisma Client 7.10.0). Não foi necessário junction. `node_modules` não é versionado; sem impacto no git.

## 4. Pendências / handoffs

1. **Merge de `onda-029/security-alerts` → main** segue pendente (decisão do Agente 00 / humano). A branch agora contém: SSRF cnpj (`8b9d3050a6`, aprovado pelo 09), ReDoS+doc hash (`a5cd8b9bba`), deps Dependabot (`0b31100bb4`). Os fixes ReDoS/hash **ainda não passaram por parecer do Agente 09** — recomendo submeter `a5cd8b9bba` a revisão antes do merge.
2. **`tsc --noEmit` repo-wide não é gate limpo** neste ambiente (tipos Prisma/bullmq/better-auth não resolvidos) — erro em `apiKey.service.ts:78` é ambiental, não do diff. Se o projeto espera tsc verde, investigar geração de tipos Prisma (possível `prisma-client` generator path) — fora do escopo.
3. **Regeneração do `pnpm-lock.yaml` na main** (item R9 do Vito) agora está parcialmente coberta por esta branch — ao mergear, o residual Dependabot de effect deve fechar; confirmar no painel Dependabot após merge.
4. **Rotação de secrets (R1–R8)** — ação humana P0, inalterada.
5. Lock `.agents/MISSAO_ATIVA-EXECUTOR-20261130-ONDA029-HARVEST.md` encerrado (STATUS: CONCLUIDO). Locks nunca são apagados.
