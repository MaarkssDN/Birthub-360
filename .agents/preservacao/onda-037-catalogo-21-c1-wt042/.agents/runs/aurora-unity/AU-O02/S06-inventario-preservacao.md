# AU-O02-S06 — Inventário técnico de preservação Aurora Glass v3.x

- **Missão:** B360-MISSAO-AURORA-UNITY-001 · Fase 0.1 (AU-O02) · Slot S06 · Executor: **12 — Vera** (Migrações e Rollouts)
- **Data:** 2026-12-04 · **Modo:** LEITURA (somente `git` read-only, `ls`, `grep`, `sha256sum`, `python` para hash-object --stdin; zero escrita Git/código)
- **Base:** repo `D:\Github\Birthub-360` · branch `onda-037-catalogo-21-c1` · HEAD `4a0c45071a92fa4abe3e960ae00a64c83369c59a` (confere com lock `.agents/MISSAO_ATIVA-AURORA-UNITY.md`)
- **Predecessor direto:** `.agents/runs/aurora-unity/AU-O01/S03-localizacao-baseline-v31.md` (matriz L1–L14) — lido e usado como baseline; este documento **re-verifica** e **estende** (novo achado L15).

## T02 — Auditoria do estado atual do escopo

Fatos verificados nesta sessão:

- HEAD `4a0c4507` **não contém** a camada Aurora Glass: `src/styles/` = `globals.css`, `luxury-tokens.css`, `official-identity.css` (+`AGENTS.md`); `src/components/icons/` = `BrandIcons.tsx`, `BrandIconsExtended.tsx`, `brandIconBase.tsx`, `index.ts` (sem `Icon3D.tsx`); `src/main.tsx:11-12` importa só `globals.css` + `official-identity.css`; `docs/design/` não tem `identidade-unificada/` nem `AURORA-GLASS-V3*.md`.
- `git merge-base --is-ancestor 8b4d92729e HEAD` → **SIM** (commit-base do RESTORE.md é ancestral do HEAD).
- `git merge-base --is-ancestor 16c1e07240 HEAD` → **NÃO** (candidato v3.2 não está no HEAD).
- `git merge-base --is-ancestor b3a3fc1370 HEAD` → **NÃO** (`integracao/lote-5` não está no HEAD).
- Trabalhos equivalentes/paralelos: ver T03 (branches/worktrees de preservação).

## T03 — Verificação de hashes, SHAs, patches e branches (TODAS as evidências re-executadas)

### 3.1 Patch canônico

| Item | Valor verificado |
|---|---|
| Arquivo | `.agents/handoffs/aurora-glass/v3-worktree.patch` (no HEAD) |
| SHA-256 | `538dafb8777227be2a3a2c4f8beea83687c2a8fdf6cc99d75cb7a6073574b3f3` |
| Cópia externa | `D:\PRESERVACAO\AURORA-GLASS-V3\v3-worktree.patch` — **SHA-256 IDÊNTICO** (`538dafb8…`); bate com `MANIFESTO-SHA256.txt` |
| Conteúdo | 21 arquivos: 17 tracked modificados + 4 novos (`src/styles/aurora-glass.css`, `src/components/icons/Icon3D.tsx`, `docs/design/AURORA-GLASS-V3.md`, `docs/design/AURORA-GLASS-V3.2-PLANO.md`) — confirmado por `git apply --stat` |
| Integridade | cabeçalho `diff --git`/`index`/`@@` bem-formado; `git apply --check` no HEAD → **exit 0, PASS** (ver T04) |

**Reconstrução de blobs a partir do patch** (linhas `+` dos 4 arquivos novos, `git hash-object --stdin` — read-only, sem `-w`):

| Path | Blob resultante | Identidade |
|---|---|---|
| `src/styles/aurora-glass.css` | `d9be7e3b8cd7aed6915c7eb829667b7885717d1b` | **= blob v3.1 pura** (idêntico a `onda-035/identidade-visual` e `feat/pend140-dashboard-ui-aurora-v2`) — prova byte-a-byte de que o patch preserva exatamente a v3.1 |
| `src/components/icons/Icon3D.tsx` | `a43f5dfe10f11d1cccb4aa6d791e0b3211bffc3d` | idêntico em TODAS as branches verificadas |
| `docs/design/AURORA-GLASS-V3.md` | `46cfc45b63510ab0a0bbe9008d35eafc636bd65d` | idêntico em v32/identidade-unificada/onda-035 |
| `docs/design/AURORA-GLASS-V3.2-PLANO.md` | `ac1aa6c942fc5dea37137e3c88e34262984933ae` | **NÃO presente no object store local** (`git cat-file -t` → erro de promisor/remote); versão das branches é `48b702ab…` (diferente — doc de plano foi atualizado depois do patch). Versão do patch recuperável **somente via aplicação do patch** |

### 3.2 Branches/worktrees de preservação (listagem completa `git branch -a --list '*aurora*'` + `git worktree list` + `git branch --contains`)

| Ref | SHA (rev-parse) | Worktree | `aurora-glass.css` blob | Outros artefatos | Relação com HEAD |
|---|---|---|---|---|---|
| `agente/30-aurora-glass-v32` | `16c1e07240291865ba6d9c33d9588b51d6344285` | `D:/Github/Birthub-360-worktrees/squads/squad-30/wt-aurora-v32` (**locked**) | `0b4ba8004ce7…` (v3.1+v3.2 Onda 1) | Icon3D `a43f5dfe`, V3.md `46cfc45b`, V3.2-PLANO `48b702ab` | NÃO ancestral |
| `feat/pend140-dashboard-ui-aurora-v2` | `46431637b69a4cf0b6d6bc150e66f7c0efaa81e4` | — | `d9be7e3b8cd7…` (**v3.1 pura**) | Icon3D `a43f5dfe`; **sem** `AURORA-GLASS-V3.md` no tip | NÃO verificado ancestral (não testado) |
| `onda-035/identidade-visual` | `7a3e497712a2983dd3c89b1fbf1ffaed50f2fe09` | `D:/Github/Birthub-360-worktrees/onda-035-identidade-visual` | `d9be7e3b8cd7…` (**v3.1 pura**) | Icon3D `a43f5dfe`, V3.md `46cfc45b`, V3.2-PLANO `48b702ab`, docs identidade 00–06 | NÃO verificado ancestral |
| `integracao/identidade-unificada` | `3714bf986d000d23ba630ec596729d5a91dde98d` | `D:/Github/Birthub-360-worktrees/identidade-unificada/wt-01` | `bb43304a0d61…` (**reconciliada**, marcadores v3.2) | Icon3D `a43f5dfe`, V3.md `46cfc45b`, V3.2-PLANO `48b702ab`, docs 07–08+README | NÃO verificado ancestral |
| `integracao/lote-5` | `b3a3fc13702…` (log: `b3a3fc1370 style(lote-5): ajustar formatação Biome…`) | `D:/Github/Birthub-360-worktrees/lote-5` | **`4ff4d58c1a31…` — QUARTO blob** (v3.2 formatado Biome; descendente de `16c1e072`) | V3.2-PLANO `48b702ab`; `git branch --contains 16c1e072` → confirma `agente/30-aurora-glass-v32` **e** `integracao/lote-5` | NÃO ancestral |

**Novo achado (L15):** a matriz AU-O01 listava 3 blobs de `aurora-glass.css`; há um **quarto** — `4ff4d58c` em `integracao/lote-5`, criado pelo commit `b3a3fc1370` ("ajustar formatação Biome em EmptyState.tsx e aurora-glass.css"), filho de `16c1e072`. Ou seja: o trabalho v3.2 sobrevive em **duas linhagens** — a branch original e a linhagem de integração `lote-5`.

**Tags de preservação:** `git tag -l '*aurora*'` → **nenhuma**. Risco R5 confirmado: nenhuma proteção por tag; proteção por worktree `locked` existe apenas em `wt-aurora-v32` e `candidata-integrada-20261129` (esta última não relacionada).

### 3.3 Diretório externo `D:\PRESERVACAO\` — **VERIFICADO nesta sessão** (AU-O01 não havia verificado)

`D:\PRESERVACAO\AURORA-GLASS-V3\` existe e contém:

- `MANIFESTO-SHA256.txt` (24 entradas — inclui `v3-worktree.patch`, `handoff-preservacao.md`, `RESTORE.md`, `RELATORIO-ENCERRAMENTO.txt`, `CONSOLIDACAO-IDENTIDADE-VISUAL-UNIFICADA.md` e os 21 arquivos em `arquivos/`)
- `RESTORE.md` — procedimento de restauração com commit-base `8b4d92729e`, `git apply --check` como validação prévia
- `v3-worktree.patch` — **byte-idêntico** ao do repo (SHA-256 confere)
- `arquivos/` — cópia integral dos 21 arquivos
- `D:\PRESERVACAO\V2-OUTRA-FRENTE\` existe — **não inspecionado** (RESTORE.md manda NÃO incorporar; fora do escopo S06)

## T04 — Confronto patch × HEAD

- `git apply --stat` → 21 arquivos, +955/−54.
- **`git apply --check .agents/handoffs/aurora-glass/v3-worktree.patch` → exit 0, PASS.** `git apply --check` é estritamente read-only (simula aplicação, não escreve em working tree nem index — confirmado: nenhum arquivo modificado; `git status` não foi alterado por este comando).
- Interpretação: o contexto dos 17 arquivos modificados no HEAD `4a0c4507` **ainda é compatível** com o patch — ou seja, o patch aplicaria limpo hoje. Os 4 arquivos novos não existem no HEAD (sem conflito de "already exists").
- Arquivos do patch que existem/divergem no HEAD: todos os 17 tracked existem; divergência real só seria detectada no apply — como `--check` passou, **as regiões de contexto estão intactas**. (Análise estática + check read-only; NÃO executado `git apply`.)

## T06 — Baseline de build / PWA / ferramentas (leitura de configs; nenhum build executado)

### package.json scripts relevantes (verbatim)

- `build`: `vite build && esbuild server.ts --bundle --platform=node --format=cjs --packages=external --sourcemap --outfile=dist/server.cjs && npm run verify:pwa-precache`
- `verify:pwa-precache`: `tsx scripts/pwa/verify-precache.ts`
- `typecheck`: `node --max-old-space-size=8192 ./node_modules/typescript/bin/tsc --noEmit`
- `lint`/`lint:ci`: `biome lint src`; `format:check`: `biome format src`
- `test:unit`: `vitest run -c vitest.unit.config.ts --no-file-parallelism`; `test:integration`: `vitest run -c vitest.integration.config.ts --no-file-parallelism` (com `pretest:integration` = prepare-integration-env + `prisma migrate deploy` em `.env.test`); `test:e2e`/`test:visual`: Playwright
- `release:check`: `node scripts/release-gate.js`; `check:bundle-budget`, `check:public-budget`: scripts CI

### PWA / precache (`vite.config.ts`)

- `VitePWA` (`vite-plugin-pwa`): `registerType: 'autoUpdate'` (l.17); `devOptions.enabled: false` (l.70)
- Manifest PWA completo (l.19–51): name "Birth Hub 360", `start_url: '/app'`, ícones 192/512 + maskable, shortcuts CRM/Prospecção
- Workbox `generateSW` (l.52–68): `globPatterns` = js/css/html/ico/png/svg/woff2; `runtimeCaching` fonts CacheFirst 1 ano; `navigateFallbackDenylist` = `/^\/api\//`, `/^\/webhook\//`
- `scripts/pwa/verify-precache.ts`: gate pós-build — exige `dist/sw.js` com `precacheAndRoute([...])`, **`MIN_PRECACHE_ENTRIES = 20`**, falha se entradas < mínimo ou URL sem arquivo em `dist/` (comentário documenta achado real de precache vazio)
- `manualChunks` agressivo (l.155–238): vendor-react/motion/icons/dnd/echarts/excel/charts/auth/tiptap/pdf/carousel/3d — relevante para budget de bundle pós-Aurora

### Versões declaradas (package.json `dependencies`/`devDependencies`)

`typescript ^6.0.3` · `vitest ^4.1.12` (+`@vitest/coverage-v8`, `vitest-mock-extended`) · `@playwright/test ^1.63.0` / `playwright ^1.63.0` (+`@axe-core/playwright`) · `@biomejs/biome ^2.5.14` · `vite ^6.4.4` · `vite-plugin-pwa ^1.3.0` · `workbox-window ^7.4.1` · `@vitejs/plugin-react ^5.0.4` · `@tailwindcss/vite ^4.3.5`

### Estado de `node_modules` — **PARCIAL / NÃO VERIFICADO**

`node_modules/` existe (~820 entradas, `package-lock.json` lockfileVersion 3; também há `pnpm-lock.yaml` — dupla lockfile, observação) mas os diretórios `typescript`, `vitest`, `vite`, `playwright`, `@biomejs/biome`, `vite-plugin-pwa` **não contêm `package.json`** (só `lib/`/`dist/`) → instalação incompleta/corrompida ou layout não-padrão. Versões efetivamente instaladas: **NÃO VERIFICADO**. Nenhum build/teste executado (fora do modo).

## T05 — Proposta de recuperação verificável (PROPOSTA — nada executado)

### Opção A — Restaurar v3.1 pura (menor risco, prova byte-a-byte disponível)

1. Em worktree isolada a partir do HEAD (ou do commit-base `8b4d92729e`, que é ancestral do HEAD): `git worktree add <path> -b <branch-nova> HEAD` (execução por Tess/agente autorizado — NÃO por este slot).
2. `git apply --check .agents/handoffs/aurora-glass/v3-worktree.patch` (já comprovado PASS no HEAD) → `git apply`.
3. **Verificação por hash** (obrigatória):
   - `git hash-object src/styles/aurora-glass.css` deve = `d9be7e3b8cd7aed6915c7eb829667b7885717d1b`
   - `git hash-object src/components/icons/Icon3D.tsx` deve = `a43f5dfe10f11d1cccb4aa6d791e0b3211bffc3d`
   - `git hash-object docs/design/AURORA-GLASS-V3.md` deve = `46cfc45b63510ab0a0bbe9008d35eafc636bd65d`
   - `git hash-object docs/design/AURORA-GLASS-V3.2-PLANO.md` deve = `ac1aa6c942fc5dea37137e3c88e34262984933ae` (versão do patch; a `48b702ab` das branches é mais nova — decisão qual adotar)
4. Gates: `npm run typecheck` → `biome lint src` → `npm run build` (inclui `verify:pwa-precache`) → evidências E1–E11 + Silas (fluxo já definido em AU-O01-S03).

### Opção B — Restaurar v3.2 (mais avançada, requer decisão de fonte)

- Fonte candidata homologada em gates: `16c1e07240` (blob `0b4ba800`). Alternativas: reconciliada `bb43304a` (`integracao/identidade-unificada`) ou formatada `4ff4d58c` (`integracao/lote-5`). **Escolha da fonte canônica = deliberação humana/00 — NÃO VERIFICADO qual é a pretendida** (AU-O01 R1 mantido; agora são 4 blobs, não 3).
- Verificação por hash pós-restore: `git hash-object src/styles/aurora-glass.css` ∈ {`0b4ba800…`, `bb43304a…`, `4ff4d58c…`} conforme fonte escolhida.

### Opção C — Blindagem da preservação (sem exclusões)

- Criar tags anotadas de preservação (proposta a Tess/00): ex. `preservacao/aurora-glass-v31` → `d9be7e3b` não é commit; tags devem apontar para commits: `16c1e07240`, `3714bf986d`, `7a3e497712`, `46431637b6`, `b3a3fc1370`. Alternativa: `git bundle create` das refs para `D:\PRESERVACAO\` (há precedente: `todas-refs-20261127.bundle` já existe lá).
- Worktree `wt-aurora-v32` já está `locked` — manter lock; avaliar lock nas demais worktrees Aurora.

## T07 — Validação do inventário

- Cobertura: T01–T08 mapeados; todos os SHAs/blobs citados foram re-executados nesta sessão via `git rev-parse`/`ls-tree`/`cat-file`/`hash-object`/`merge-base`/`branch --contains`.
- Fatos × hipóteses: o quarto blob `4ff4d58c` e a linhagem `lote-5` são **fatos** (evidência `git ls-tree`/`log`/`--contains`). A interpretação "lote-5 = formatação Biome do v3.2" é hipótese forte (mensagem do commit + blob descendente), não diff-verificada.
- NÃO VERIFICADO: `D:\PRESERVACAO\V2-OUTRA-FRENTE\` (conteúdo), integridade SHA-256 dos 24 arquivos de `arquivos/` (manifesto lido, hashes não re-computados um a um — apenas patch e amostras), versões instaladas em `node_modules`, se `feat/pend140`/`onda-035`/`integracao` são ancestrais de alguma ref de release, estado de `origin/main` (`1aaebb82`) quanto a Aurora.
- Riscos: R1 (agora 4 blobs) mantido; R5 confirmado (zero tags `*aurora*`); novo R6: `node_modules` parcial pode invalidar gates locais até `npm install`; blob `ac1aa6c9` (V3.2-PLANO do patch) ausente do object store — depende do patch/`D:\PRESERVACAO` para recuperação.
- Limitações: git lento (~1–3 min); um `git cat-file` tentou fetch remoto (partial clone) — sem `fetch` executado por mim; comandos read-only apenas.
