# AU-O01-S01 — ADR: Autoridade de Tokens (globals.css × FONTE-DE-VERDADE.md)

- **Missão:** B360-MISSAO-AURORA-UNITY-001 · Onda AU-O01 (Fase 0 — decisões e documentação)
- **Slot:** AU-O01-S01 — Autoridade de tokens
- **Executor:** Agente 33 — Célia (ID real atribuído pelo Agente 00 em `.agents/MISSAO_ATIVA-AURORA-UNITY.md:41`)
- **Modo:** DOC — somente formalização documental. Nenhum CSS, código, dependência ou CI alterado.
- **Data:** 2026-12-04 (sessão Devin)
- **Base Git:** branch `onda-037-catalogo-21-c1` · HEAD `4a0c45071a92fa4abe3e960ae00a64c83369c59a` · worktree suja de outras missões (não tocada)
- **Status:** PROPOSTA PARA DECISÃO DO AGENTE 00 — não é aprovação; veredito técnico apenas.

---

## 1. Contexto e preflight (T01)

| Item | Valor | Evidência |
|---|---|---|
| ID real | 33 — Célia | `.agents/MISSAO_ATIVA-AURORA-UNITY.md:41`; `.agents/MATRIZ_PROPRIEDADE.md:51` |
| Gate | Fase 0/0.1 autorizada; Fase 1+ BLOQUEADA; NO-GO global | `.agents/MISSAO_ATIVA-AURORA-UNITY.md:8,15,68-69` |
| Locks | NEXUS PRIME (`devin-*` worktrees, escopo disjunto), BIRTH ZERO, BIRTH FORGE, ONDA-035/037 no checkout | `.agents/MISSAO_ATIVA-AURORA-UNITY.md:29-32` |
| Ownership | `src/styles/**` consta na matriz para o agente `33` (MATRIZ:51) e na missão 33 original (`.agents/missions/33-celia-design-tokens-v2.md:29`); porém `src/styles/AGENTS.md:5` e o lock (`MISSAO_ATIVA-AURORA-UNITY.md:29`) citam "Agente 03" como dono — **divergência de ownership a reconciliar pelo 00** | ver §7 Riscos |
| Modo permitido | DOC: criar Markdown em `.agents/runs/aurora-unity/` e handoff em `.agents/handoffs/` | prompt do slot S01 |
| Baseline | HEAD `4a0c4507`; `git status` com sujeira preexistente de outras missões — preservada | `git status --porcelain` |

## 2. Fontes auditadas (T02)

### 2.1 Arquivos CSS reais neste checkout (branch `onda-037-catalogo-21-c1`)

| Arquivo | Linhas | Papel observado | Evidência |
|---|---|---|---|
| `src/styles/globals.css` | 1990 | Tokens `:root`/`.dark`, bloco `@theme` Tailwind v4, `@font-face` self-hosted, utilities legadas | `src/styles/globals.css:5` (`@import "tailwindcss"`), `:200-400` (`:root`), `:572-719` (`.dark`), `:721+` (`@theme`) |
| `src/styles/official-identity.css` | 520 | Receita consumidora: importa tokens canônicos de `identidade-visual/birthhub360/tokens/` e remapeia variáveis da plataforma | `src/styles/official-identity.css:1-2` (@imports), `:6-61` (adaptadores), `:70-84` (light), `:267-315` (remaps hex→AA) |
| `src/styles/luxury-tokens.css` | 331 | Receita `--lux-*` + classes `.lux-*`; **sem importador no entry chain** | `src/styles/luxury-tokens.css:14-116` (tokens), `:123-331` (classes); `src/index.css:1-2` importa-o, mas `src/main.tsx:11-12` não importa `index.css` |
| `src/styles/design-v2.css` | — | **AUSENTE neste checkout** | `git ls-tree HEAD src/styles/` lista apenas 3 CSS |
| `src/styles/motion-v2.css` | — | **AUSENTE neste checkout** | idem |
| `src/styles/aurora-glass.css` | — | **AUSENTE neste checkout** (existe na branch `feat/pend140-dashboard-ui-aurora-v2`, commit `46431637b6`) | `git ls-tree feat/pend140-dashboard-ui-aurora-v2 src/styles/` |

### 2.2 Arquivos CSS equivalentes em outra branch (leitura via `git show`, read-only)

Na branch `feat/pend140-dashboard-ui-aurora-v2` existem `aurora-glass.css` (481 linhas), `design-v2.css` (193 linhas), `motion-v2.css` (49 linhas). Nessa branch `main.tsx` importa `globals.css` + `official-identity.css` + `aurora-glass.css`; `design-v2.css`/`motion-v2.css` **não** aparecem no import chain de `main.tsx` (verificado via `git show ...:src/main.tsx`). **NÃO VERIFICADO** se são carregados por outro entry ou lazy import.

### 2.3 Fontes normativas e de tokens

- `identidade-visual/v2/FONTE-DE-VERDADE.md` — autoridade normativa (paleta Neon fixada §3, tipografia §4, motion §7, limites §10). Escopo declarado: "somente documentação e demonstração em `identidade-visual/v2/`" (linha 3).
- `identidade-visual/birthhub360/tokens/birthhub360.css` — tokens canônicos `--color-heading-*`, `--palette-neon-*`, gradientes, fontes, raios. Header: "Hierarquia: Brandbook > Manual Visual > Manual de Produto > Catálogo" (linhas 1-6).
- `identidade-visual/v2/03-design-system/tokens/birthhub360-v2.css` + `.json` — pacote de tokens V2 (documentação/demonstração).
- `identidade-visual/v2/04-motion/motion-tokens.css` + `.json` — tokens de motion V2.
- `docs/design/TOKEN-AUDIT.md` — auditoria anterior (2026-09-30) Voice-Hub × globals.css; já afirma: "o bloco `@theme` do globals.css é a fonte autoritativa de tokens CSS" (linha 115).
- `.agents/missions/33-celia-design-tokens-v2.md` — missão original do Agente 33 (ONDA-DESIGN-PREMIUM-2026-11-24) que originou `design-v2.css` e `src/components/ui/v2/**`.
- Handoffs Aurora Glass: `.agents/handoffs/devin-para-00-preservacao-aurora-glass-v3-20261127.md` (v3 + v3.1 preservados como patch `.agents/handoffs/aurora-glass/v3-worktree.patch`); `.agents/handoffs/01-para-humano-aurora-glass-onde-1-matriz-decisao-20261128.md`, `02-...-conclusao-20261128.md`.
- `docs/design/BIRTHHUB-360-DESIGN-LANGUAGE.md`, `docs/design/BIRTHHUB-360-DESIGN-SYSTEM.md`, `docs/BrandConstitution.md` — citados como conformidade por `luxury-tokens.css:9-11`.

### 2.4 Divergência de ownership registrada

- `src/styles/AGENTS.md:5` → "Dono: Agente 03 — Design e Acessibilidade".
- `.agents/MATRIZ_PROPRIEDADE.md:51` e lock AURORA (`MISSAO_ATIVA-AURORA-UNITY.md:29`) → `src/styles/**` do agente `33` / "Agente 03 = src/styles/**".
- **Fato:** duas fontes divergem sobre o número do agente dono de `src/styles/**`. O ID real atribuído a mim é 33-Célia; a matriz oficial (linha 51) confirma `33` para `src/styles/**`. O AGENTS.md local e o lock citam "Agente 03" — provável referência a papel/generation anterior. **Ação:** registrar para decisão do 00; em modo DOC não há escrita em `src/styles/**` de qualquer forma.

## 3. ADR-001 — globals.css como autoridade técnica de tokens `@theme`

**Status:** PROPOSTO (aguarda deliberação do Agente 00; Fase 1 exige gate humano separado).

**Decisão proposta:**

1. `src/styles/globals.css` é a **única autoridade técnica** de tokens `@theme` (Tailwind v4) e das variáveis CSS canônicas `:root`/`.dark` consumidas pela plataforma.
   - Evidência de que já opera como tal: `@theme` em `globals.css:721-859+` gera utilities `--color-*`; `official-identity.css:6-61` declara-se "compatibility adapters … never redefine the canonical palette here"; `docs/design/TOKEN-AUDIT.md:115` já registra essa conclusão.
2. `identidade-visual/v2/FONTE-DE-VERDADE.md` é a **autoridade normativa** (o "quê"): paleta Neon C02 fixada (§3), tipografia Sora/Inter/IBM Plex Mono (§4), gradientes de assinatura, WCAG 2.2 AA inegociável, limites de escopo (§10).
3. `identidade-visual/birthhub360/tokens/birthhub360.css` é a **fonte de valores canônicos intermediária** (o "quanto"): seus `--color-heading-*`/`--palette-neon-*` são a camada que `official-identity.css` consome via `@import` (linhas 1-2). Relação proposta: FONTE-DE-VERDADE (norma) → birthhub360 tokens (valores) → globals.css `@theme` (implementação Tailwind) → receitas consumidoras.
4. `official-identity.css` e `luxury-tokens.css` são **receitas consumidoras**: podem declarar variáveis derivadas (`--lux-*`) e classes utilitárias (`.lux-*`, `.bh-*`), mas **não podem redefinir primitivos canônicos** (`--color-neon-*`, `--palette-neon-*`, `--color-heading-*`, `--brand`, superfícies `--bg/--surface/--ink`) fora dos adaptadores já existentes e justificados.
5. `design-v2.css` e `motion-v2.css` (branch `feat/pend140-dashboard-ui-aurora-v2`) são **candidatos a avaliação, não fusão**: `design-v2.css` propõe paleta "navy + gold" própria (`--navy-*`, `--gold-*` hardcoded) com segundo bloco `@theme` — risco de dupla autoridade de tokens Tailwind se importado junto a `globals.css`. `motion-v2.css` consome tokens já existentes (`--duration-fast`, `--ease-standard`) e adiciona guarda `prefers-reduced-motion` — baixo risco, mas depende de confirmar se `globals.css` já cobre o caso (ele cobre, parcialmente, em `globals.css` — há media queries de reduced-motion no arquivo; NÃO VERIFICADO se cobrem `.motion-v2-*` se o arquivo for mergeado).
6. **Aurora Glass v3.1** (`aurora-glass.css` + patch `.agents/handoffs/aurora-glass/v3-worktree.patch`) deve ser **preservado como camada de receita**: seus tokens derivam de `var(--surface)`, `var(--line)`, `var(--brand)` (verificado no head do arquivo na branch) — compatível com a hierarquia proposta, desde que continue importado depois de `globals.css`/`official-identity.css` (ordem já praticada em `main.tsx` da branch pend140: globals → official-identity → aurora-glass).

**Consequências:**

- Nenhum arquivo CSS muda nesta fase; a decisão formaliza o que o código já pratica e dá base para AU-O03+ (fundação de tokens) auditarem contra um critério único.
- Itens 8–10, 18 e 30 do checklist de 100 **permanecem NÃO LOCALIZADOS** na fonte original (o pacote da missão declara o mapa como "preliminar", `06_RASTREABILIDADE_ITENS_AURORA.txt`). Reconciliação é escopo de AU-O01-S04; este ADR não os cobre.

## 4. Mapa de divergências entre os CSS (T04)

Legenda: ✅ conforme · ⚠️ divergência a avaliar · ❌ conflito potencial · — ausente no checkout.

| Tema | globals.css | official-identity.css | luxury-tokens.css | design-v2.css* | motion-v2.css* | aurora-glass.css* |
|---|---|---|---|---|---|---|
| Autoridade `@theme` | ✅ única no checkout | — (não usa `@theme`; remapeia vars) | — | ❌ segundo `@theme` com paleta navy/gold própria | — | — |
| Paleta Neon C02 | ✅ `#00d4ff/#ff2d9b/#ffc107` + `#8b7dff`/`#8b5cf6` iris | ✅ mapeia para `--color-heading-*` canônicos | ⚠️ mesmos hex neon mas nomes `--lux-*` paralelos + `--lux-neon-iris:#8b7dff` vs `--iris:#8b5cf6` no globals (hex distintos para "íris") | ❌ navy `#0a0f1e`/`#0f172a` + gold `#d97706` — paleta diferente da Neon C02 | — | ✅ deriva de tokens (sem hex de marca próprio) |
| Fundo Dark | ✅ `#0d0d0d` (`.dark`, L580) | via `--color-background` canônico | ✅ `--lux-obsidian:#0d0d0d` | ⚠️ `--navy-900:#0a0f1e` como base dark | — | via `--surface` |
| Fundo Light | ⚠️ `:root` usa `--bg:#f0efe9`/`#fff` surfaces (não `#F4F7FB` literal) | ⚠️ overrides light com `#0369a1`/`#475569` etc. | ❌ sem variantes light (só `:root` escuro) | ⚠️ off-white `#fafaf9` | — | via tokens |
| Tipografia | ✅ Sora/Inter/IBM Plex Mono self-hosted (`:13-198`, stacks `:373-385`) | ✅ referencia `--font-display/interface/mono` canônicos | ⚠️ `--lux-font-mono` prioriza **JetBrains Mono** antes de IBM Plex Mono (L51) — diverge da fonte fixa | — | — | — |
| Motion tokens | ✅ `--duration-*`/`--ease-*` (`:390-399`) | — | ⚠️ `--lux-duration-*`/`--lux-ease-*` paralelos com valores distintos (180/280/750ms) | — | ✅ consome `--duration-fast` etc. do globals | ⚠️ `--motion-fast:160ms`/`--ease-spring-soft` (spring elástico — TOKEN-AUDIT.md:65 marca easing spring como "banned" no design system) |
| Cascata/import | entry: `main.tsx:11` | `main.tsx:12` (depois de globals) | `index.css:2` — **órfão**: `index.css` não é importado por `main.tsx` nem por nenhum entry encontrado | não importado em `main.tsx` (branch pend140) | não importado em `main.tsx` (branch pend140) | `main.tsx:13` (branch pend140, depois dos demais) |
| Utilitários | `.glass-panel`, `.vancouver-*`, badges coolors etc. | `.bh-*`, remaps de contraste AA (`:267-315`, `:488-520`) | `.lux-*` (331 linhas de classes) | nenhuma manual (só `@theme`) | `.motion-v2-*` | classes `aurora-*` (fora do escopo S01) |
| `prefers-reduced-motion` | ✅ parcial (várias regras) | ✅ (`:212-219`) | ✅ (`:267-280`) | — | ✅ guarda global | ✅ (header declara) |

\* design-v2/motion-v2/aurora-glass **não existem neste checkout**; análise feita sobre `git show feat/pend140-dashboard-ui-aurora-v2:src/styles/<arquivo>`.

**Divergências materiais identificadas:**

- **D1 — Dupla autoridade `@theme` potencial:** `design-v2.css` (branch pend140) declara `@theme` próprio com paleta navy/gold. Se um dia for importado junto de `globals.css`, duas fontes de utilities Tailwind coexistem — viola o princípio "globals.css única autoridade". Recomendação: qualquer merge futuro deve ou (a) migrar tokens v2 para variáveis `:root` não-`@theme`, ou (b) exigir decisão explícita de substituição.
- **D2 — `luxury-tokens.css` órfão de import:** `src/index.css` (que o importa) não é referenciado por `main.tsx`, `index.html` ou vite config neste checkout. As classes `.lux-*` consumidas por `src/features/landing/luxury/**` (7 arquivos) provavelmente renderizam sem estilo — **NÃO VERIFICADO em runtime** (pode haver import dinâmico ou entry alternativo não localizado; busca por `index.css`/`luxury-tokens` em `src/**` só achou comentários).
- **D3 — Iris com dois hex:** globals usa `--iris:#8b5cf6`/`--red-violet:#8b5cf6` (`:260`) e `--coolors-purple:#8b7dff` no dark (`:595`); `--lux-neon-iris:#8b7dff` (`luxury-tokens.css:35`); FONTE-DE-VERDADE fixa `#8B7DFF` como "Íris". O `#8b5cf6` vs `#8b7dff` é divergência real a reconciliar (S02/S03 provavelmente cobrem; registro aqui por ser token de cor).
- **D4 — Light `#F4F7FB`:** FONTE-DE-VERDADE fixa Light `#F4F7FB`; `globals.css :root` usa `--bg:#f0efe9` e surfaces brancas — não encontrei `#f4f7fb` literal no globals (NÃO VERIFICADO se aparece em official-identity/birthhub360 tokens). Reconciliação pendente — não inventar.
- **D5 — JetBrains Mono:** `luxury-tokens.css:51` coloca "JetBrains Mono" antes de "IBM Plex Mono"; fontes fixas são Sora/Inter/IBM Plex Mono. Divergência documental/receita.
- **D6 — Easing spring:** `aurora-glass.css` define `--ease-spring-soft: cubic-bezier(0.34,1.4,0.64,1)`; `docs/design/TOKEN-AUDIT.md:65` marca easing spring como "Banned" pelo design motion system. Preservação Aurora Glass v3.1 vs regra de motion — decisão humana necessária se houver conflito (S03 trata preservação; aqui registro o ponto de atrito).
- **D7 — `--neon-lime`/`--coolors-*`:** globals mantém `--neon-lime:#d4f434` (`:222`) e paleta Coolors (`:592-596`) fora da Neon C02 — são extensões legadas; não violam a norma (que fixa 4 neon + fundos), mas devem ser tratadas como derivadas, não primárias.

## 5. Regras de camadas e importação propostas (T05) — proposta de ADR

**Camadas (de cima para baixo na cascata):**

```
L0  FONTE-DE-VERDADE.md          — norma (o quê é oficial)
L1  identidade-visual/birthhub360/tokens/*.css — valores canônicos de marca
L2  src/styles/globals.css       — autoridade técnica: @theme + :root/.dark + @font-face
L3  src/styles/official-identity.css — adaptadores de compatibilidade (consome L1/L2)
L4  src/styles/luxury-tokens.css — receita .lux-* (consome L2; hoje órfã)
L5  src/styles/aurora-glass.css  — receita de superfícies (consome L2 via vars; preservar)
L6  src/styles/design-v2.css / motion-v2.css — candidatas; NÃO fundir sem ADR próprio
L7  CSS de feature (Landing*.css, Sidebar.css, etc.) — consomem tokens; não redefinem
```

**Regras de importação propostas:**

1. Ordem obrigatória quando múltiplas camadas forem carregadas: `globals.css` → `official-identity.css` → `luxury-tokens.css` (se reativada) → `aurora-glass.css` → `design-v2/motion-v2` (somente se homologadas). Justificativa: receitas consomem variáveis definidas em L2; `official-identity.css` já declara "Import after globals.css" (`:5`).
2. `@theme` só pode existir em `globals.css`. Novos `@theme` em receitas são proibidos (elimina D1).
3. Receitas não redefinem primitivos canônicos; divergências de valor viram proposta de mudança em L1/L2 via handoff ao dono de `src/styles/**`, nunca override local silencioso.
4. Tokens derivados de tema (variantes light/dark) seguem o idioma já praticado: `:root` base + `.dark` overrides + tokens `-active` calibrados por `color-mix` para WCAG AA (padrão documentado em `globals.css:246-361`).
5. Classes utilitárias de receita (`.lux-*`, `.bh-*`, `.aurora-*`) são permitidas; hex literal novo em receita exige justificativa e revisão AA.
6. `prefers-reduced-motion` deve ser garantido por camada que introduz motion (motion-v2 já tem guarda própria; aurora-glass idem).
7. Qualquer reativação de `index.css`/`luxury-tokens.css` exige decisão do 00 (muda superfície visual da landing) — fora do escopo DOC.

## 6. Itens do checklist de 100 — cobertura deste slot

- Itens potencialmente relacionados a "autoridade de tokens": 1–2 (tokens TS/utilitários → AU-O03-S01), 11 (classes arbitrárias → AU-O03-S03), 17 (semanticTokensValidator CI → AU-O03-S04), 12–16/19–20 (tokens semânticos/motion → AU-O04), 36–40 (fontes → AU-O06).
- **Itens 8–10, 18 e 30: NÃO LOCALIZADOS.** O pacote declara o mapa como preliminar e manda reconciliar na fonte original (`06_RASTREABILIDADE_ITENS_AURORA.txt`: "Antes de iniciar Fase 1, enumerar TODOS os 100 IDs individualmente"). A fonte original do checklist não está no pacote nem foi localizada no repo nesta sessão — **NÃO VERIFICADO**. Escopo de AU-O01-S04; não inventei conteúdo.

## 7. Riscos e limitações

- **R1 — Ownership divergente** de `src/styles/**` (Agente 03 no AGENTS.md local vs agente 33 na matriz/lock). Não bloqueia o modo DOC; bloqueia escrita futura em CSS até deliberação.
- **R2 — Ausência de design-v2/motion-v2/aurora-glass neste checkout:** análise feita via `git show` da branch `feat/pend140-dashboard-ui-aurora-v2`. Se essa branch não for a base de integração, as conclusões D1/D6 podem mudar. NÃO VERIFICADO qual branch é a candidata de integração.
- **R3 — `luxury-tokens.css` órfão:** evidência estática forte, mas não executei build/runtime (modo DOC proíbe jobs com estado; e seria fora de escopo). Confirmar em AU-O02.
- **R4 — Git lento** (~1–3 min/comando, registrado no lock): comandos usados foram read-only (`git ls-tree`, `git show`, `git log`, `git status`).
- **R5 — Escopo temporal:** este ADR reflete o HEAD `4a0c4507` em 2026-12-04; a worktree contém alterações não commitadas de outras missões que não foram auditadas.
- **R6 — Nenhum teste executado:** modo DOC não roda build/typecheck/lint/testes. Não declaro conformidade WCAG ou funcional — apenas mapeamento documental.
