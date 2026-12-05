# AU-O01-S03 — Decisão de Identidade e Preservação (Violeta / Agente 30)

- **Missão:** B360-MISSAO-AURORA-UNITY-001 · Fase 0 (AU-O01) · Slot S03
- **Executor:** 30 — Violeta (Coordenador Produto/UX/Design)
- **Modo:** DOC — somente formalização documental. Nenhum CSS, código,
  dependência, CI, commit ou push foi alterado.
- **Data:** 2026-12-04
- **Base Git:** branch `onda-037-catalogo-21-c1` @
  `4a0c45071a92fa4abe3e960ae00a64c83369c59a` (worktree suja de outras
  missões — não tocada)

---

## T01 — Preflight do slot

| Item | Valor | Fonte |
|---|---|---|
| ID real | 30-Violeta | `.agents/MISSAO_ATIVA-AURORA-UNITY.md` §Agentes designados |
| Papel na missão | AU-O01-S03 — Identidade e preservação (Aurora Glass v3.1) | idem |
| Gate | Fase 0/0.1 autorizado pelo orquestrador humano; Fases 1+ BLOQUEADAS; NO-GO global | idem §Gates/§Escopo |
| Locks ativos | NEXUS PRIME (5 worktrees `devin-*`, escopo disjunto), BIRTH ZERO, BIRTH FORGE, ONDA-035/037 no checkout | idem §Ownership |
| Ownership | `identidade-visual/**` e `documentacao-aplicacao/**` → Agente 39 (Tina); `src/styles/**`, `src/components/ui/**`, tailwind → Agente 33 (Célia); layout → Agente 31/02; `src/components/index.ts` → Agente 30. **Este slot NÃO escreve em nenhum desses caminhos** — artefatos restritos a `.agents/runs/aurora-unity/` e `.agents/handoffs/` | `.agents/MATRIZ_PROPRIEDADE.md` |
| Baseline | HEAD `4a0c4507`; `origin/main` `1aaebb82`; git lento (~1–3 min/cmd, Defender) — limitação de ambiente | `.agents/MISSAO_ATIVA-AURORA-UNITY.md` §Base Git |

## T02 — Auditoria do estado atual do escopo

### Onde a identidade visual vive no repo (fatos)

1. **Autoridade normativa:** `identidade-visual/v2/FONTE-DE-VERDADE.md`
   (49 linhas). Fixa: nome "Birthub 360°", posicionamento, **paleta Neon
   C02** (`#00D4FF`/`#FF2D9B`/`#FFC107`/`#8B7DFF`, Dark `#0D0D0D`,
   Light `#F4F7FB`), tipografia Sora/Inter/IBM Plex Mono, "Neon
   Editorial Cinematic", Motion em 2 níveis, 29 personagens, logos
   oficiais, e **limites** (§10: nada aplicado à plataforma real).
   Itens `[PENDENTE]` explícitos (grafia do nome; contagem de
   personagens/agentes).

2. **Tokens L1 canônicos:** `identidade-visual/birthhub360/tokens/`
   (`birthhub360.css/.json/.ts`, `characters.css/.json/.ts`).
   `birthhub360.css` define `--color-heading-{cyan,blue,gold,pink,iris}`,
   `--grad-brand` (`135deg #00D4FF→#FF2D9B→#FFC107`), `--grad-cta`,
   `--grad-orbit`, glows `0 0 24px rgba(...,0.45)`, `--palette-neon-*`,
   fontes self-hosted. É o arquivo importado por
   `src/styles/official-identity.css:1`.

3. **Autoridade técnica @theme:** `src/styles/globals.css`
   (`@theme` na linha 721; `@font-face` Sora/Inter/IBM Plex Mono nas
   linhas 13–202; literais Neon em 730–737; tons Light AA em 740–742;
   `--color-warning: #f59e0b` em 789). `src/main.tsx:11-12` importa
   **somente** `globals.css` + `official-identity.css` —
   `luxury-tokens.css` existe em `src/styles/` mas **não é importado**
   por `main.tsx` (órfão confirmado por handoff 01-para-humano §achado 4).

4. **Receitas consumidoras:** `src/styles/official-identity.css`
   (520 linhas — adaptadores `--bg/--surface/--ink/--brand` → tokens
   canônicos + remapeamentos light/dark, ex.: `:71-80` força
   `--brand: #0369a1` no light) e `src/styles/luxury-tokens.css`
   (331 linhas — camada "luxury" com `--lux-*`; **não carregada**;
   diverge: `--lux-font-mono` lista `"JetBrains Mono"` antes de
   `"IBM Plex Mono"` — `luxury-tokens.css:51`).

5. **Documentos normativos vs. receitas:**
   - `identidade-visual/v2/` — 7 frentes documentais (auditoria,
     brandbook, design-system, motion, componentes, matriz, relatório)
     + `FONTE-DE-VERDADE.md` + `assets/` (29 SVGs de personagens + logos
     copiados). `v2/03-design-system/tokens/birthhub360-v2.css` existe.
   - `identidade-visual/brand-system/` — 10 pastas (00-GOVERNANCA →
     09-PLANO-DE-EVOLUCAO), incl. `04-DESIGN-SYSTEM/{design-tokens,
     temas,foundations,...}.md`.
   - `docs/design/` — BIRTHHUB-360-DESIGN-LANGUAGE/SYSTEM.md,
     TOKEN-AUDIT.md (auditoria voice-hub × globals), MODERNIZACAO-UI,
     REDESIGN reports.
   - **`identidade-visual/tokens.md` diverge da autoridade:** documento
     "Manual Canônico de Design Tokens" (dono declarado: Agente 39/Tina,
     atualizado 20/11/2026) prescreve CTA primário
     `bg-indigo-600 text-white`, superfícies `bg-white dark:bg-slate-950`,
     feedback emerald/red — **paleta indigo/slate incompatível com Neon
     C02** e com a regra "texto nunca branco puro" da FONTE-DE-VERDADE.
     Candidato a reconciliação documental (handoff a Tina/00).

6. **Trabalhos equivalentes já existentes (não duplicar):**
   - Aurora Glass v3.0+v3.1: implementado e preservado (ver T04 doc de
     localização) — patch `.agents/handoffs/aurora-glass/v3-worktree.patch`,
     branches `agente/30-aurora-glass-v32`, `onda-035/identidade-visual`,
     `integracao/identidade-unificada`, `feat/pend140-dashboard-ui-aurora-v2`.
   - Plano v3.2 (tokens `--type-*`/`--neon-*`, Icon3D, fallbacks
     `@supports`/`data-perf="low"`): implementado na Onda 1 da branch
     `agente/30-aurora-glass-v32` @ `16c1e07240` — ver handoff
     `02-para-humano-aurora-glass-onde-1-conclusao-20261128.md`.
   - Documentação de identidade unificada (camadas L1–L6, de-para de
     tokens, brandbook): `docs/design/identidade-unificada/` em
     `onda-035/identidade-visual` (00–06 + RELATORIO-EXECUTIVO) e
     `integracao/identidade-unificada` (README + 07 + 08) — **ausente do
     checkout atual**.
   - Skill operacional `.agents/skills/aurora-glass-system/SKILL.md`
     (presente no HEAD) — taxonomia de 5 níveis de superfície, escala de
     neon translúcido, Icon3D, fallbacks, motion L6, checklist de saída.
   - `src/components/ui/AuroraButton.tsx` + teste — presente no HEAD,
     **sem importadores em `src/`** (grep: somente o próprio arquivo);
     usa gradiente cônico arco-íris hardcoded (`#ff7358,#f797c2,#00d4ff,
     #41e5c5,#ac82ff,#f7ae6b`) e pill `#0b1117` — paleta divergente do
     Neon C02; relação com Aurora Glass v3 **não estabelecida**
     (hipótese: predecessor/protótipo; NÃO VERIFICADO).

### Documentos normativos vs. receitas — conclusão da auditoria

- **Normativo (autoridade):** `FONTE-DE-VERDADE.md` + `globals.css`
  `@theme` + tokens L1 `birthhub360.*` + handoffs de preservação Aurora.
- **Receita/consumidor (não normativo):** `official-identity.css`,
  `luxury-tokens.css` (órfã), `tokens.md` (divergente — indigo/slate),
  CSS de landing (`Landing360*.css`, `LandingAdaptive.css`,
  `LandingRegenerationV4.css` — ver T05 doc), `hub-orbit.css`,
  `design-v2.css`/`motion-v2.css` (somente em branches de preservação).

## T03 — Registro de decisão: Neon C02 e Aurora Glass v3.1 PRESERVADOS

**Decisão (formal, sem alteração visual):**

1. **Paleta Neon C02 é a paleta oficial e imutável** nesta missão:
   `#00D4FF` (azul), `#FF2D9B` (rosa), `#FFC107` (dourado), `#8B7DFF`
   (íris); superfícies Dark `#0D0D0D` / Light `#F4F7FB`; textos nunca
   branco/preto puro; gradientes de assinatura do DESIGN.md;
   paridade Light/Dark; WCAG 2.2 AA inegociável. Fonte:
   `FONTE-DE-VERDADE.md` §3–§4, §10.

2. **Aurora Glass v3.1 é a camada de superfície preservada a reconciliar**
   (não reescrever, não inventar variações): vidro fosco real
   (color-mix 72–82% + backdrop-blur + hairline + sombras `--depth-*`),
   neon "aveludado" para texto (`--neon-text-*` = canônica 76–80% +
   primário), taxonomia de 5 níveis de superfície, Icon3D em CSS puro,
   motion comercial×operacional com `prefers-reduced-motion`.
   Fontes: `RELATORIO-ENCERRAMENTO-AURORA-GLASS-20261127.txt` §3–§4,
   `.agents/skills/aurora-glass-system/SKILL.md`, handoffs
   `devin-para-00-preservacao-aurora-glass-v3-20261127.md` e
   `02-para-humano-aurora-glass-onde-1-conclusao-20261128.md`.

3. **Extensão v3.2 já implementada e NÃO homologada:** tokens
   `--type-*`/`--neon-*`, utilities `.type-*`, Icon3D v3.2, fallbacks
   `@supports`/`prefers-reduced-transparency`/`data-perf="low"` —
   existem no candidato `16c1e07240` (`agente/30-aurora-glass-v32`),
   com typecheck/lint/build PASS, mas **NO-GO até parecer independente
   (Agente 09/Silas) e evidências E1–E11 pendentes**. A v3.2 é o estado
   mais avançado preservado; a v3.1 é a baseline homologável.

4. **Status de conformidade:** NO-GO global vigente. Nada desta decisão
   autoriza alterar `src/`, fazer merge/push/deploy ou apagar qualquer
   artefato divergente — conflitos mapeados em
   `S03-limites-e-paridade.md` são **diagnóstico**, não ordem de
   correção.

5. **Proibições reafirmadas:** não neutralizar neon; não substituir por
   pastéis; não usar `#FFF`/branco puro como texto; não criar paleta
   paralela fora de L1; não manter sistemas concorrentes de
   card/botão/motion; `prefers-reduced-motion` obrigatório; derivar
   variações via `color-mix()` sobre tokens — nunca hex novo.
