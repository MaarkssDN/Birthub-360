# HANDOFF — AU-O02-S06 · Preservação técnica (Vera)

De: **12 — Vera** (Squad 10 — Migrações e Rollouts; executor funcional AU-O02-S06)
Para: **Agente 00 (orquestrador AURORA UNITY)** → Tess (94, Git/CI) → Silas (09, auditoria)
Onda: **AU-O02** (Fase 0.1 — baseline/inventário) · Slot funcional **S06**
Status: **resolvido** (inventário técnico completo; propostas NÃO executadas — modo LEITURA; sem autoaprovação)
Prioridade: normal
Bloqueador-ref: N/A (mas ver riscos R1/R5/R6 — aguardam deliberação)
Data: 2026-12-04 · Modo: **LEITURA** (zero alterações Git/código/instalação/jobs)

## Gate / autorizações

- Lock: `.agents/MISSAO_ATIVA-AURORA-UNITY.md` — AU-O02 autorizada em MODO LEITURA; Fases 1+ bloqueadas; NO-GO global vigente.
- Ownership respeitada: slot produziu apenas `.agents/runs/aurora-unity/AU-O02/` e este handoff. Nenhuma escrita em `src/`, `prisma/`, `docs/design/` ou configs.
- Base: `D:\Github\Birthub-360` · `onda-037-catalogo-21-c1` @ `4a0c45071a92` (confere lock).

## Base / SHA / worktree

- Artefatos criados (área de governança):
  - `.agents/runs/aurora-unity/AU-O02/S06-inventario-preservacao.md` (entrega completa T01–T07)
  - `.agents/handoffs/AU-O02-S06-vera.md` (este arquivo)
- Worktree suja de outras missões: não tocada.

## Tarefas — resultado por ID

| Tarefa | Status | Resultado |
|---|---|---|
| T01 Preflight | CONCLUÍDA | ID 12-Vera, gate AU-O02 LEITURA, ownership e baseline HEAD registrados |
| T02 Auditoria do estado | CONCLUÍDA | HEAD sem Aurora Glass (fato re-verificado); trabalhos equivalentes = branches/worktrees de preservação (T03) |
| T03 Inventário hashes/SHAs/patches/branches | CONCLUÍDA | Ver tabela abaixo + doc de inventário §T03 |
| T04 Patch × HEAD | CONCLUÍDA | **`git apply --check` PASS (exit 0) no HEAD** — patch aplica limpo hoje; 21 arquivos (17 tracked + 4 novos); check é read-only confirmado |
| T05 Recuperação verificável | CONCLUÍDA (proposta) | 3 opções documentadas com verificação por `git hash-object` — nada executado |
| T06 Baseline build/PWA/tools | CONCLUÍDA | Scripts, VitePWA/Workbox, `verify-precache` (MIN=20), versões declaradas e estado de `node_modules` (parcial — NÃO VERIFICADO) |
| T07 Validação | CONCLUÍDA | Fatos×hipóteses separados; NÃO VERIFICADO explícitos; riscos R1/R5/R6 |
| T08 Handoff | CONCLUÍDA | Este documento |

## Fatos-chave para o orquestrador

1. **Integridade do patch confirmada em duas cópias independentes:** `.agents/handoffs/aurora-glass/v3-worktree.patch` ≡ `D:\PRESERVACAO\AURORA-GLASS-V3\v3-worktree.patch` (SHA-256 `538dafb8…`, bate com `MANIFESTO-SHA256.txt`). `D:\PRESERVACAO\AURORA-GLASS-V3\` foi **VERIFICADO** (AU-O01 não havia verificado): contém `arquivos/` (21 arquivos), `RESTORE.md`, `MANIFESTO-SHA256.txt` (24 entradas), `handoff-preservacao.md`, `RELATORIO-ENCERRAMENTO.txt`, `CONSOLIDACAO-IDENTIDADE-VISUAL-UNIFICADA.md`. `V2-OUTRA-FRENTE\` existe mas não foi inspecionado (RESTORE.md proíbe incorporar).
2. **O patch É a v3.1 pura, provado por hash:** reconstruí os blobs dos 4 arquivos novos a partir do patch (`git hash-object --stdin`, sem escrita) — `aurora-glass.css` → `d9be7e3b8cd7…`, byte-idêntico aos blobs de `onda-035/identidade-visual` e `feat/pend140-dashboard-ui-aurora-v2`. Icon3D `a43f5dfe`, V3.md `46cfc45b` também idênticos entre si.
3. **NOVO — quarto blob de `aurora-glass.css`:** `4ff4d58c1a31…` existe em `integracao/lote-5` @ `b3a3fc1370` ("ajustar formatação Biome…", filho de `16c1e072`). O trabalho v3.2 sobrevive em **duas linhagens**: `agente/30-aurora-glass-v32` (blob `0b4ba800`) e `integracao/lote-5` (blob `4ff4d58c`, formatado). AU-O01 listava 3 blobs — agora são **4**.
4. **`git apply --check` PASS no HEAD `4a0c4507`:** o patch v3.1 aplica limpo sobre o checkout atual (contexto dos 17 arquivos intacto). Recuperação via patch é tecnicamente viável hoje — mas exige worktree/branch autorizada (Tess/agente; Fases 1+ bloqueadas).
5. **Risco R5 confirmado e ampliado:** zero tags `*aurora*`; nenhuma branch de preservação tem proteção explícita além do lock da worktree `wt-aurora-v32`. Proposta (não executada): tags `preservacao/*` nos 5 commits (`16c1e07240`, `3714bf986d`, `7a3e497712`, `46431637b6`, `b3a3fc1370`) ou `git bundle` para `D:\PRESERVACAO\` (precedente: `todas-refs-20261127.bundle`).
6. **Blob `ac1aa6c9` (V3.2-PLANO.md do patch) ausente do object store local** — `git cat-file` falhou com erro de promisor/remote. As branches carregam a versão atualizada `48b702ab`. Recuperação da versão do patch depende do próprio patch/`D:\PRESERVACAO`.
7. **Baseline de build/PWA registrado:** `npm run build` = vite build + esbuild server + `verify:pwa-precache` (`MIN_PRECACHE_ENTRIES=20`, `dist/sw.js` obrigatório); VitePWA `autoUpdate`, `navigateFallbackDenylist` `/api/`+`/webhook/`; toolchain declarada: TS ^6.0.3, Vitest ^4.1.12, Playwright ^1.63.0, Biome ^2.5.14, Vite ^6.4.4, vite-plugin-pwa ^1.3.0.
8. **`node_modules` parcial:** diretórios de typescript/vitest/vite/playwright/biome existem mas **sem `package.json`** — instalação incompleta/corrompida; versões instaladas NÃO VERIFICADO; gates locais podem falhar até `npm install` (R6). Dupla lockfile (`package-lock.json` + `pnpm-lock.yaml`) observada.

## Arquivos lidos (principais)

`.agents/runs/aurora-unity/AU-O01/S03-localizacao-baseline-v31.md` (baseline), `.agents/MISSAO_ATIVA-AURORA-UNITY.md`, `.agents/handoffs/aurora-glass/v3-worktree.patch` (cabeçalho + `git apply --stat/--check`), `D:\PRESERVACAO\AURORA-GLASS-V3\{MANIFESTO-SHA256.txt,RESTORE.md}` (+ `ls` do diretório), `package.json`, `vite.config.ts`, `scripts/pwa/verify-precache.ts` (cabeçalho), `src/main.tsx` (imports), `.agents/handoffs/AU-O01-S03-violeta.md` (formato).

## Comandos executados (somente leitura)

`git rev-parse HEAD/branches`, `git branch -a --list '*aurora*'`, `git worktree list`, `git ls-tree <ref> -- <paths>`, `git cat-file -t`, `git merge-base --is-ancestor`, `git branch --contains 16c1e072…`, `git log --oneline`, `git tag -l`, `git apply --stat` e **`git apply --check`** (estritamente read-only — simulação, sem escrita em working tree/index; confirmado exit 0 sem alteração de estado), `sha256sum`, `git hash-object --stdin` (sem `-w`), `python` (reconstrução de blobs do patch), `ls`, `grep`, `node -e`/`grep` para versões. **Nenhum**: commit, push, checkout, stash, fetch, apply real, install, build, teste, escrita fora das áreas autorizadas.

## Testes / scanners

NÃO APLICÁVEL — modo LEITURA sem alteração de código. Verificações = inspeção Git (SHAs, blobs, árvores, merge-base, contains), hashes SHA-256, reconstrução de blobs via `hash-object --stdin` e `git apply --check` (read-only).

## Pendências / handoffs sugeridos

- **Para 00/Tess:** decisão sobre tags/bundle de preservação (R5) e escolha da fonte canônica v3.x entre **4 blobs** (R1 ampliado: `d9be7e3b` v3.1 ×2 refs, `0b4ba800` v3.2-original, `bb43304a` reconciliada, `4ff4d58c` v3.2-Biome em lote-5).
- **Para 00/02:** `node_modules` parcial (R6) — `npm install` necessário antes de qualquer gate local futuro.
- **Para Silas (09):** evidências deste inventário podem ser auditadas pelos SHAs/blobs citados — todos re-executáveis.
