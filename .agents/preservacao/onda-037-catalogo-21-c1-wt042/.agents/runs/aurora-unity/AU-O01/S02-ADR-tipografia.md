# S02-ADR-TIPOGRAFIA — ADR Tipográfico Sora / Inter / IBM Plex Mono

- **Missão:** B360-MISSAO-AURORA-UNITY-001 · Onda AU-O01 (Fase 0) · Slot AU-O01-S02
- **Executor:** Agente 39 — Tina (Marca, ativos e documentação de produto)
- **Data:** 2026-12-04 · **Modo:** DOC (somente formalização documental)
- **Base:** branch `onda-037-catalogo-21-c1` @ `4a0c45071a92fa4abe3e960ae00a64c83369c59a`
- **Autoridade normativa:** `identidade-visual/v2/FONTE-DE-VERDADE.md` §4 (tipografia fixada)
- **Status:** PROPOSTA DOCUMENTAL — não altera código, CSS, tokens ou dependências. Implementação pertence a fases futuras autorizadas (AU-O06, Fase 3a — tipografia).

---

## 1. Contexto e decisão

A FONTE-DE-VERDADE.md §4 fixa a trinca tipográfica oficial:

| Família | Papel | Pesos | Tracking |
|---|---|---|---|
| **Sora** | Display/títulos, heros, botões de ação, números de destaque comercial | 400/600/700/800 | `-0.02em` |
| **Inter** | Interface de alta densidade: menus, tabelas, modais, formulários, corpo | variável | `-0.012em` + `font-feature-settings: "cv05","cv11","ss01"` |
| **IBM Plex Mono** | Dados, métricas, logs, código, KPIs | 400/500/600/700 (+italic 400) | tabular-nums em colunas numéricas |

**Decisão registrada (ADR):** adotar Sora/Inter/IBM Plex Mono como stack canônica única do produto, self-hosted, sem dependência de fontes remotas nem de fontes de sistema para identidade. Qualquer documento, token ou receita que apresente outra família (Plus Jakarta Sans, JetBrains Mono, Montserrat, Playfair Display, Nunito, Outfit) como primária está **superado** e deve ser marcado como referência histórica (ver `S02-DIVERGENCIAS-DOCUMENTAIS.md`, tarefa T06).

## 2. Estado técnico verificado (evidências)

### 2.1 Fontes carregadas hoje — FATO

- `src/styles/globals.css:13-198` — 15 blocos `@font-face`, todos self-hosted em `/fonts/` (WOFF2 + fallback TTF), `font-display: swap`, `unicode-range` latin/latin-ext:
  - **Inter** variável `400 800` (2 faces: latin-ext, latin) — linhas 13–35.
  - **IBM Plex Mono** pesos 400 (normal+italic), 500, 600, 700 — linhas 40–173.
  - **Sora** variável `100 800` (2 faces) — linhas 175–198.
- Arquivos físicos confirmados em `public/fonts/`: `inter-latin{,-ext}.woff2`, `sora-latin{,-ext}.woff2`, `ibm-plex-mono-{400,400-italic,500,600,700}-{latin,latin-ext}.{woff2,ttf}` + `OFL-IBM-Plex-Mono.txt`. **Não há arquivos JetBrains Mono, Plus Jakarta Sans, Montserrat ou Playfair Display em `public/fonts/`** (listagem do diretório).
- `index.html` — nenhuma referência a fontes (sem `<link>` Google Fonts/preconnect); fontes chegam exclusivamente via CSS. FATO (grep sem ocorrências de `font|preconnect|stylesheet`).
- Comentário de cabeçalho `globals.css:1-10` registra a decisão TAREFA-SANEAMENTO-017/BT360-DT-0020: "nenhuma fonte remota… pilhas apontam apenas para Sora, Inter e IBM Plex Mono"; famílias remotas (Plus Jakarta Sans/Nunito/Outfit) removidas.

### 2.2 Cadeia de tokens tipográficos — FATO

- `globals.css:373-385` (`:root`):
  - `--font-brand-sans`: `"Inter", ui-rounded, -apple-system-subheadline, system-ui, …`
  - `--font-brand-display`: `"Sora", "Inter", system-ui, …`
  - `--font-brand-mono`: `"IBM Plex Mono", ui-monospace, monospace`
  - `--font-features-rounded: "cv05","cv11","ss01"`; `--tracking-rounded: -0.012em`; `--tracking-display: -0.02em`
- `globals.css:722-724`: aliases Tailwind `--font-sans/--font-display/--font-mono`.
- `globals.css:1073-1078`: `body` aplica `--font-sans` + `font-feature-settings` + `letter-spacing` — Inter é a fonte base do produto.
- `identidade-visual/birthhub360/tokens/birthhub360.css:18-27`: stack canônica upstream `--font-display: Sora`, `--font-interface: Inter`, `--font-mono/--font-data/--font-kpi/--font-code: IBM Plex Mono`; `--font-features-rounded` idêntico.
- `src/styles/official-identity.css:43-45`: adapta `--font-brand-*` → tokens canônicos (`--font-heading/--font-interface/--font-data`).
- `src/styles/luxury-tokens.css:49-57`: `--lux-font-display` Sora, `--lux-font-body` Inter, **`--lux-font-mono: "JetBrains Mono", "IBM Plex Mono", …`** — primeira escolha (JetBrains Mono) **não está self-hosted**; na prática cai no fallback IBM Plex Mono. Divergência a reconciliar (ver §4).

### 2.3 Escala tipográfica vigente — FATO

`globals.css:934-945` (`--text-h1..h6`, expostos como utilitários Tailwind `text-h1..h6`):

| Nível | Tamanho | Line-height |
|---|---|---|
| h1 | `clamp(1.625rem, 3.2vw, 2.375rem)` | 1.15 |
| h2 | `clamp(1.35rem, 2.5vw, 1.85rem)` | 1.2 |
| h3 | `clamp(1.15rem, 2vw, 1.5rem)` | 1.25 |
| h4 | `clamp(1rem, 1.2vw + 0.5rem, 1.25rem)` | 1.3 |
| h5 | `clamp(0.9rem, 0.8vw + 0.5rem, 1.1rem)` | 1.35 |
| h6 | `clamp(0.8rem, 0.5vw + 0.5rem, 0.95rem)` | 1.4 |

Não existe token `--text-display`/hero no `--text-*` atual (comentário `globals.css:924-930` registra consolidação; display hero documentado apenas nos docs V2 como `clamp(2.5rem,5vw,4rem)`).

### 2.4 Pesos e tracking aplicados a headings — FATO + divergência interna

`globals.css:1184-1238`:
- h1–h3: `font-family: var(--font-display)` (Sora), `letter-spacing: -0.01em`; h1/h2 peso 700, h3 peso 600.
- h4–h6: `font-family: var(--font-display)` (Sora), `letter-spacing: -0.02em`; peso 600.
- **Divergência comentário×código:** o comentário em `globals.css:1184-1189` afirma que "Subtítulo 16-20 e Corpo 10-14 usam Inter (h4-h6)", mas ambas as regras usam `var(--font-display)` (Sora). O comentário está **desatualizado** — h4–h6 hoje renderizam em Sora. Registrar para correção documental/código em fase autorizada (propriedade: Agente 03, `src/styles/**`).
- A regra normativa da missão para este slot ("H4–H6 ink", tipografia semântica) conflita com o "nunca branco/preto" imposto a **todos** os headings pelo bloco de policing — tratado no ADR de hierarquia (`S02-ADR-hierarquia-titulos.md`) e em T05.

## 3. Trabalho equivalente já existente

- `identidade-visual/v2/03-design-system/README.md:86-88` — papéis Sora/Inter/IBM Plex Mono já documentados de forma convergente com a FONTE-DE-VERDADE (display/interface/data; tracking; `tabular-nums`).
- `identidade-visual/v2/06-matriz/matriz-conformidade-final.md:39` — marca a trinca como "CONFORME — já implementado (self-hosted `public/fonts/`)".
- `docs/design/BIRTHHUB-360-DESIGN-LANGUAGE.md` §3 e `docs/design/BIRTHHUB-360-DESIGN-SYSTEM.md` §3 — contêm escalas tipográficas, porém com famílias divergentes (ver divergências documentais).
- Não foi localizado ADR formal anterior de tipografia no repositório (busca por `ADR`/`adr` em `docs/` e `.agents/` não retornou documento equivalente neste escopo — busca limitada; **NÃO VERIFICADO** exaustivamente).

## 4. Riscos e pontos de atenção

1. **JetBrains Mono como primeira escolha** em `luxury-tokens.css:51` sem arquivo self-hosted — efeito real: fallback silencioso para IBM Plex Mono. Risco baixo (resultado visual idêntico à stack canônica), mas é divergência de declaração. Correção pertence a Agente 03 via handoff; **não editar em modo DOC**.
2. **`ui-rounded` na pilha de `--font-brand-sans`** (`globals.css:374`) — família de sistema não garantida; se indisponível, cai em system-ui. Aceitável como fallback; documentar que a fonte institucional de interface é Inter.
3. **Sora variável 100–800** carrega pesos além dos oficiais (400/600/700/800); a norma restringe uso a 400/600/700/800 — peso 500 de Sora é possível tecnicamente mas não sancionado. Recomendação: evitar `font-weight:500` em Sora até decisão expressa.
4. **Escala `--text-h1..h6` é a única escala vigente**; docs V2 citam `display`/`body`/`body-sm`/`label`/`data`/`mono` que não existem como tokens `--text-*` — lacuna a formalizar na Fase 3a (AU-O06), não inventar aqui.
5. Fase 1 (implementação tipográfica) permanece **BLOQUEADA** — este ADR é insumo, não autorização.

## 5. Critérios de aceite deste ADR

- [x] Trinca canônica registrada com papéis, pesos e tracking da FONTE-DE-VERDADE §4.
- [x] Evidências arquivo:linha do estado técnico real (fontes, tokens, escala, headings).
- [x] Divergências internas e externas identificadas e classificadas (fato × hipótese × NÃO VERIFICADO).
- [x] Nenhuma alteração de código/CSS/dependência — modo DOC respeitado.
- [ ] Validação independente (Silas/Agente 09) e deliberação do Agente 00 — pendente por desenho.
