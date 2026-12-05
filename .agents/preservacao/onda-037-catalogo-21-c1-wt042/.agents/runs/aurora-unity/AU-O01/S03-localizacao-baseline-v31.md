# AU-O01-S03 — Localização do baseline e dos patches Aurora Glass v3.1

- **Missão:** B360-MISSAO-AURORA-UNITY-001 · Fase 0 · Slot S03 · MODO DOC
- **Executor:** 30 — Violeta · **Data:** 2026-12-04
- **Método:** somente leitura (`git log/branch/ls-tree/rev-parse/show`,
  `ls`, `grep`). Nenhum checkout, merge ou escrita fora de
  `.agents/runs/` e `.agents/handoffs/`.
- **Base do checkout atual:** `onda-037-catalogo-21-c1` @ `4a0c4507`.

## Fato central

**No checkout atual (HEAD `4a0c4507`) a camada Aurora Glass NÃO existe
em `src/`.** `src/styles/` contém apenas `globals.css`,
`official-identity.css`, `luxury-tokens.css`; `src/components/icons/`
não tem `Icon3D.tsx`; `main.tsx:11-12` importa só `globals.css` +
`official-identity.css`. Todo o trabalho Aurora Glass v3.x está
preservado em **branches, patches e diretórios externos** — risco de
perda se branches forem podadas (handoff de preservação já alertava:
trabalho era não-commitado à época; hoje está commitado nas branches
abaixo).

## Matriz de localização (evidências verificadas)

| # | Local | Conteúdo | Evidência (arquivo:linha / SHA / blob) |
|---|---|---|---|
| L1 | `.agents/handoffs/aurora-glass/v3-worktree.patch` | Patch completo v3.0+v3.1 (21 arquivos: 17 tracked + 4 novos) | presente no HEAD; handoff `devin-para-00-preservacao-aurora-glass-v3-20261127.md` §2–§4 |
| L2 | `.agents/handoffs/devin-para-00-preservacao-aurora-glass-v3-20261127.md` | Inventário + hashes `git hash-object` dos 20 arquivos + instruções RESTORE | linhas 50–73 (tabela de hashes) |
| L3 | `.agents/handoffs/RELATORIO-ENCERRAMENTO-AURORA-GLASS-20261127.txt` | Relatório definitivo: decisões estéticas, v3.0/v3.1, riscos, preservação, escopo da consolidação | §3–§12 |
| L4 | `.agents/handoffs/00-para-humano-aurora-glass-inventario-onde-0-20261128.md` | Inventário Onda 0 (superfícies, matriz S1–S10, itens não verificados) | arquivo inteiro |
| L5 | `.agents/handoffs/01-para-humano-aurora-glass-onde-1-matriz-decisao-20261128.md` | Matriz de decisão ilha V2 / feedback / dead code | Parte A/B + 6 decisões pendentes |
| L6 | `.agents/handoffs/02-para-humano-aurora-glass-onde-1-conclusao-20261128.md` | **Candidato Onda 1 homologado em gates** (typecheck/lint/build PASS) | §1–§7 |
| L7 | `.agents/skills/aurora-glass-system/SKILL.md` | Skill operacional da camada (taxonomia, neon translúcido, Icon3D, fallbacks, motion, checklist) | arquivo inteiro (108 linhas) |
| L8 | Branch `agente/30-aurora-glass-v32` @ `16c1e07240291865ba6d9c33d9588b51d6344285` (2026-11-28) | **Estado mais avançado: v3.1 + v3.2 Onda 1** — `src/styles/aurora-glass.css` (blob `0b4ba800…`, contém seções "AURORA GLASS v3.1" l.343, "v3.2" l.487/615/661, `--type-display` l.502, `--neon-100-*` l.517–520, `.type-*` l.545+), `Icon3D.tsx`, `docs/design/AURORA-GLASS-V3.md` + `AURORA-GLASS-V3.2-PLANO.md`, adoções `.type-*` em PageTitleCard/EmptyState, heurística `data-perf="low"` em `main.tsx` | `git rev-parse` + `git show` (evidência acima); handoff L6 §3 |
| L9 | Branch `onda-035/identidade-visual` @ `7a3e497712a2983dd3c89b1fbf1ffaed50f2fe09` (2026-11-29) | Preservação ONDA-035/ONDA-006: `docs/design/identidade-unificada/` **00–06 + 03-E-RECONCILIACAO-V2 + RELATORIO-EXECUTIVO.html** (9 arquivos); `src/styles/aurora-glass.css` = **blob `d9be7e3b8cd7` — idêntico ao hash do patch v3.1 preservado**; também `design-v2.css`, `motion-v2.css`, `Icon3D.tsx` | `git ls-tree` (9 paths); `git rev-parse` blob |
| L10 | Branch `integracao/identidade-unificada` @ `3714bf986d000d23ba630ec596729d5a91dde98d` (2026-11-30) | Reconciliação "114 entradas identidade unificada v2 (ONDA-028 residual)": `docs/design/identidade-unificada/README.md` + `07-DE-PARA-TOKENS.md` + `08-BRANDBOOK-IDENTIDADE-UNIFICADA.md`; `aurora-glass.css` blob `bb43304a…` — **contém marcadores v3.2** (4 ocorrências `type-display`/`v3.2`) — versão reconciliada, distinta dos blobs L8/L9; `Icon3D.tsx`, `design-v2.css`, `motion-v2.css` presentes | `git ls-tree` + `git cat-file` (grep count=4) |
| L11 | Branch `feat/pend140-dashboard-ui-aurora-v2` @ `46431637b69a4cf0b6d6bc150e66f7c0efaa81e4` (2026-11-29) | Commit único "design system v2, aurora-glass, feedback states, a11y SkipLink e refatoração Landing360/CRM Drawer"; `aurora-glass.css` = **blob `d9be7e3b8cd7` (v3.1 pura)**; `Icon3D.tsx`, `AURORA-GLASS-V3*.md`, `AuroraButton` | `git ls-tree` + `git rev-parse` |
| L12 | `D:\PRESERVACAO\AURORA-GLASS-V3\` (externo ao repo) | Cópia integral + `MANIFESTO-SHA256.txt` (24 entradas) + `RESTORE.md` + `arquivos/` | citado em L3 §7 e handoff L2 §5 — **NÃO VERIFICADO nesta sessão** (path fora do repo; não inspecionado) |
| L13 | `D:\PRESERVACAO\V2-OUTRA-FRENTE\` (externo) | 23 arquivos da frente V2, separada até reconciliação | idem — **NÃO VERIFICADO** |
| L14 | `feat/squad-100-criacao-20261125` @ `2f7feeaa2c` | Branch-base histórica do trabalho Aurora (SHA-base `8b4d92729e` é ancestral); **não contém** `docs/design/identidade-unificada/` nem `aurora-glass.css` no tip | `git ls-tree` |

## Cadeia de custódia (reconstruída)

1. 2026-11-27 — v3.0+v3.1 implementada **não-commitada** na worktree
   principal → patch + manifesto SHA-256 em `.agents/handoffs/aurora-glass/`
   e `D:\PRESERVACAO\` (L1–L3, L12).
2. 2026-11-28 — worktree `wt-aurora-v32`, branch `agente/30-aurora-glass-v32`;
   `git apply` validado byte-a-byte vs manifesto; Onda 1 (v3.2 tokens)
   commitada → candidato `16c1e07240` (L8, L6).
3. 2026-11-28/29 — frentes paralelas de identidade unificada
   (`identidade-unificada` docs 00–06) e consolidação PEND-140 →
   preservadas em `onda-035/identidade-visual` (L9) e
   `feat/pend140-dashboard-ui-aurora-v2` (L11, v3.1 pura).
4. 2026-11-30 — reconciliação ONDA-028 residual →
   `integracao/identidade-unificada` @ `3714bf986d` com docs 07–08 e
   aurora-glass reconciliada contendo v3.2 (L10).
5. HEAD atual `4a0c4507` — **nenhuma dessas camadas está presente**;
   apenas os artefatos de governança (L1–L7) e `AuroraButton.tsx`.

## Riscos e pendências de localização

- **R1 (alto):** três blobs distintos de `aurora-glass.css` coexistem
  (`d9be7e3b` v3.1 pura ×2 branches; `0b4ba800` v3.1+v3.2 onda-1;
  `bb43304a` reconciliada c/ v3.2). A reconciliação definitiva é decisão
  humana/00 — **não escolher fonte por conta própria**.
- **R2:** `docs/design/identidade-unificada/00–06` existem somente em
  `onda-035/identidade-visual`; `07–08`+README somente em
  `integracao/identidade-unificada`. Nenhum dos dois conjuntos está no
  HEAD nem na `origin/main` verificada (`1aaebb82` — NÃO VERIFICADO se
  contém; não inspecionado).
- **R3:** diff integral `bb43304a` vs `0b4ba800` não executado (git
  lento); presume-se reconciliação das duas frentes — hipótese,
  marcada NÃO VERIFICADO.
- **R4:** `D:\PRESERVACAO\*` não inspecionado — integridade dos
  manifestos SHA-256 reportada como verificada em 2026-11-27, não
  revalidada.
- **R5:** branches de preservação não têm proteção explícita contra
  prune — recomendo à Tess/00 avaliar `git branch` protection ou tag
  de preservação (proposta, não executada — modo DOC).
