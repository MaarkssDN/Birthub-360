# S02-INVENTARIO-FONTES — Inventário de fontes carregadas, fallbacks, pesos e métricas

- **Missão:** B360-MISSAO-AURORA-UNITY-001 · Onda AU-O02 (Fase 0.1 — baseline e inventário) · Slot AU-O02-S02 (Fontes e geometria)
- **Executor:** Agente 39 — Tina · **Data:** 2026-12-04 · **Modo:** LEITURA (somente leitura/pesquisa/relatório)
- **Base:** branch `onda-037-catalogo-21-c1` @ `4a0c45071a92fa4abe3e960ae00a64c83369c59a` (confirmado via `git rev-parse HEAD`)
- **Escopo:** fontes (carregamento, famílias, fallbacks, pesos, métricas tipográficas). Geometria em `S02-escala-geometria.md`.
- **Autoridade normativa:** `identidade-visual/v2/FONTE-DE-VERDADE.md` §4; ADRs AU-O01-S02 (`S02-ADR-tipografia.md`, `S02-ADR-hierarquia-titulos.md`)

---

## 1. Fontes carregadas — FATO

### 1.1 `@font-face` no bundle principal

`src/styles/globals.css` contém **14 blocos `@font-face`** (contagem via `grep -c "@font-face"`), todos self-hosted sob `/fonts/` (público em `public/fonts/`), `font-display: swap`, `unicode-range` latin/latin-ext, com fallback TTF onde aplicável:

| Família | Peso(s) | Faces | Linhas (globals.css) | Arquivos físicos (`public/fonts/`) |
|---|---|---|---|---|
| **Inter** | variável `400 800` | 2 (latin-ext, latin) | 13–35 | `inter-latin-ext.woff2`, `inter-latin.woff2` |
| **IBM Plex Mono** | 400 normal | 2 | 40–65 | `ibm-plex-mono-400-{latin-ext,latin}.{woff2,ttf}` |
| **IBM Plex Mono** | 400 italic | 2 | 67–92 | `ibm-plex-mono-400-italic-{latin-ext,latin}.{woff2,ttf}` |
| **IBM Plex Mono** | 500 | 2 | 94–119 | `ibm-plex-mono-500-*` |
| **IBM Plex Mono** | 600 | 2 | 121–146 | `ibm-plex-mono-600-*` |
| **IBM Plex Mono** | 700 | 2 | 148–173 | `ibm-plex-mono-700-*` |
| **Sora** | variável `100 800` | 2 (latin-ext, latin) | 175–198 | `sora-latin-ext.woff2`, `sora-latin.woff2` |

- `public/fonts/` também contém `OFL-IBM-Plex-Mono.txt` (licença) e o diretório `public/fonts/brand/` com **10 arquivos Nunito** (`nunito-{italic,normal}-300_900-{cyrillic,cyrillic-ext,latin,latin-ext,vietnamese}.woff2`). **Nenhum `@font-face` referencia Nunito** — os arquivos estão órfãos de declaração (FATO: grep `url(` em todos os CSS não retorna referência a `brand/` ou `nunito`; ver §4 risco R3).
- `index.html:19` — comentário "Fontes oficiais self-hosted são carregadas por globals.css"; **nenhuma** `<link>`/`@import` remoto, nenhum preconnect (grep `font|preconnect|stylesheet` sem ocorrências funcionais). FATO.
- `src/main.tsx:11-12` importa apenas `./styles/globals.css` e `./styles/official-identity.css`. **`src/index.css` NÃO é importado por nenhum arquivo** (grep `import.*css` em `src/**/*.tsx|ts` + `index.html` — único entry é `/src/main.tsx`). Consequência: `src/index.css` → `@import "./styles/luxury-tokens.css"` forma uma cadeia **não carregada no bundle** (ver §3.3).
- `src/styles/official-identity.css:1-2` importa `identidade-visual/birthhub360/tokens/birthhub360.css` e `characters.css` (tokens, não fontes).
- `public/design-lab/identidade-v2/shared/core.css:4-8` declara `@font-face` próprios (Sora 100–800, Inter **100–900**, IBM Plex Mono 400/500/600) apontando para `../../../fonts/*.woff2` — escopo restrito ao design-lab (`public/design-lab/`), fora do bundle do app. Divergência de peso Inter (100–900 vs 400–800) registrada como achado de laboratório, não de produção.

### 1.2 Famílias referenciadas em CSS/TSX fora dos tokens

FATO (grep `font-family` em `src/**/*.css` fora de `globals.css`, e `fontFamily` em `src/**/*.tsx|ts`):

- Todas as ocorrências produtivas usam pilhas canônicas ou tokens: `var(--bh-font-{sans,display,mono})` (LandingHeroN1.css, ~30 ocorrências), `var(--font-brand-*)`, `var(--font-interface)`, literais `"Inter"/"Sora"/"IBM Plex Mono"` com fallbacks `system-ui`/`monospace` (Landing360.css, Landing360Impeccable.css, LandingAdaptive.css, LandingInnovative.css, voice-hub).
- `src/components/brand/BirthHubLogo.tsx:147` — SVG `fontFamily="Sora, sans-serif"`; `src/features/characters/*` — `fontFamily: 'Sora, sans-serif'` inline (4 ocorrências).
- `src/components/pdf/PDFExport.tsx` — `fontFamily: 'Helvetica'/'Helvetica-Bold'` (PDF.js/react-pdf, fora do escopo visual web — exceção aceitável, NÃO VERIFICADO se há requisito de marca no PDF).
- `src/lib/email/meetingInvite.ts` e `src/features/commercial-intelligence/application/executiveExport.ts:204` — `system-ui,sans-serif` em HTML de e-mail/relatório exportado (contexto fora do app; fallback de sistema é o correto para e-mail).
- **Nenhuma família não-canônica** (Montserrat, Playfair, Plus Jakarta, Nunito, Outfit, JetBrains Mono como primeira escolha efetiva) aparece em `font-family`/`fontFamily` de código produtivo — FATO.

## 2. Tokens e pilhas efetivas — FATO

### 2.1 Pilhas declaradas

| Token | Definição | Local |
|---|---|---|
| `--font-brand-sans` | `"Inter", ui-rounded, -apple-system-subheadline, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif` | `globals.css:373-375` |
| `--font-brand-display` | `"Sora", "Inter", system-ui, -apple-system, sans-serif` | `globals.css:381` |
| `--font-brand-mono` | `"IBM Plex Mono", ui-monospace, monospace` | `globals.css:382` |
| `--font-features-rounded` | `"cv05","cv11","ss01"` | `globals.css:383` |
| `--tracking-rounded` | `-0.012em` | `globals.css:384` |
| `--tracking-display` | `-0.02em` | `globals.css:385` |
| `--font-sans/--font-display/--font-mono` (Tailwind) | aliases `var(--font-brand-*)` | `globals.css:722-724` (@theme) |
| `--font-display/--font-interface/--font-data/--font-mono/--font-kpi/--font-code` | canônicos upstream (Sora/Inter/IBM Plex Mono) | `identidade-visual/birthhub360/tokens/birthhub360.css:18-27` |
| `--font-brand-*` adaptados | `official-identity.css:43-45` → tokens canônicos | consumidora |

- `body` (`globals.css:1073-1078`): `font-family: var(--font-sans)` = Inter; `font-feature-settings` + `letter-spacing: var(--tracking-rounded)` aplicados globalmente.
- `--font-brand-sans` contém `ui-rounded` como segundo item — família de sistema **não garantida** (hipótese: fallback inócuo; se ausente, cai em system-ui — mesmo comportamento documentado no ADR AU-O01-S02 §4.2).

### 2.2 Utilitários de fonte em uso (TSX, contagem)

| Utilitário | Ocorrências | Família efetiva |
|---|---|---|
| `font-mono` | 571 | IBM Plex Mono |
| `font-display` | 155 | Sora |
| `font-sans` | 106 | Inter |
| `font-brand-sans`/`font-brand-display` | 1+1 | (uso direto raro) |

Pesos utilitários (TSX): `font-bold` 2017, `font-semibold` 1012, `font-medium` 605, `font-black` 419, `font-extrabold` 149, `font-normal` 40. **FATO:** `font-black` (900) e `font-extrabold` (800) somam 568 ocorrências — Inter variável cobre 400–800 (extrabold=800 ok; **black=900 excede o range declarado `400 800`** → browser sintetiza ou clampa; Sora `100 800` também não cobre 900). Risco tipográfico real a registrar (ver §5 R1).

## 3. Fallbacks, pesos e métricas

### 3.1 Fallbacks

- Pilhas terminam em `system-ui`/`sans-serif`/`monospace` genéricos — FATO. Nenhuma pilha referencia família comercial não self-hosted como dependência primária em código carregado.
- `font-display: swap` em **todos** os 14 `@font-face` — FATO. Consequência: período de fallback visível (FOUT controlado) aceito pela norma; `size-adjust`/`ascent-override` **não** declarados — métricas de fallback não ajustadas (lacuna conhecida, NÃO VERIFICADO impacto visual).

### 3.2 Pesos

- Inter: variável `400 800` → cobre normal(400), medium(500), semibold(600), bold(700), extrabold(800). **`font-black` (900) não coberto** (ver §2.2).
- Sora: variável `100 800` → cobre todos os pesos sancionados (400/600/700/800) **e** 500 e 900-limite; norma FONTE §4 restringe a 400/600/700/800 — peso 500 tecnicamente possível mas não sancionado (já registrado no ADR AU-O01-S02 §4.3).
- IBM Plex Mono: estático 400/400i/500/600/700 — cobre todo o range usado.

### 3.3 `luxury-tokens.css` — arquivo NÃO carregado (achado novo desta onda)

- `src/styles/luxury-tokens.css:51` declara `--lux-font-mono: "JetBrains Mono", "IBM Plex Mono", …` (divergência já registrada no ADR AU-O01-S02 §4.1).
- **FATO novo:** `luxury-tokens.css` só é alcançável via `src/index.css:2`, e `src/index.css` **não é importado** por `main.tsx` nem por qualquer outro módulo (verificado por grep de todos os `import '*.css'` em `src/`). Portanto o arquivo inteiro — incluindo `--lux-font-*`, `--lux-r-*` e todas as classes `lux-*` (`lux-btn-primary`, `lux-headline-hero`, etc.) — está **fora do bundle de produção**.
- **Consequência:** componentes `src/features/landing/luxury/**` usam classes `lux-*` (ex.: `LuxuryHeaderHUD.tsx:123`, `Act1Hero.tsx:43,63,72`) cujos estilos **não existem no bundle carregado** — possível superfície visual degradada na landing "luxury". Classificação: **HIPÓTESE forte** (evidência de não-importação é fato; impacto visual depende de haver fallback inline/outros CSS — Landing360*.css não definem `lux-*`, verificado por grep). Requer verificação por AU-O03-S04 (baseline visual) ou handoff ao owner (Agente 02, `src/features/landing/**`).
- Isso **rebaixa** a divergência JetBrains Mono de "fallback silencioso em runtime" para "declaração em CSS morto" — o risco prático migra de tipografia para **CSS órfão/landing quebrada**.

### 3.4 Métricas e features

- `font-feature-settings: "cv05","cv11","ss01"` aplicado via `body` (`globals.css:1077`) — FATO, conforme norma Inter.
- `letter-spacing`: `body` = `-0.012em` (`--tracking-rounded`); headings h1–h3 `-0.01em`, h4–h6 `-0.02em` (`globals.css:1194,1201`); utility avulsa `letter-spacing: 0.05em/0.055em/0.025em/-0.025em/-0.015em` em `globals.css:414,1430,1437,1611,1618,1773` — contextos variados (kickers, labels), não inventariados um a um (amostragem, NÃO VERIFICADO exaustivamente).
- `tabular-nums`: `[font-variant-numeric:tabular-nums]`/`numeric-tabular-cell` usado em AppTopbar.tsx:163 e pontualmente; IBM Plex Mono já é mono — coerente com norma.

## 4. Riscos e achados

| # | Achado | Classe | Evidência |
|---|---|---|---|
| R1 | `font-black`/`font-extrabold` (568 ocorrências TSX) excedem range Inter `400 800` / Sora `100 800` → peso 900 indisponível na face variável; browser pode sintetizar faux-bold | FATO (contagem) + HIPÓTESE (efeito visual) | §2.2 |
| R2 | `src/index.css`+`luxury-tokens.css` fora do bundle; classes `lux-*` consumidas por landing luxury sem definição carregada | FATO (cadeia de imports) + HIPÓTESE (impacto visual) | §3.3 |
| R3 | `public/fonts/brand/nunito-*.woff2` (10 arquivos) sem `@font-face` — peso morto no bundle público | FATO | §1.1 |
| R4 | Comentário×código `globals.css:1184-1189` ("h4-h6 usam Inter" vs Sora real) — já registrado AU-O01-S02; **permanece no HEAD** | FATO | ADR tipografia §2.4 |
| R5 | design-lab `core.css` declara Inter `100 900` divergente do range oficial `400 800` | FATO (fora de produção) | §1.1 |
| R6 | `ui-rounded` em `--font-brand-sans` — família de sistema não garantida | FATO (declaração) | `globals.css:374` |

## 5. Limitações

- Contagens via `grep -o | sort | uniq -c` sobre `src/**/*.tsx` — incluem arquivos de teste/fixtures e classes em strings; precisão ±. Não há execução de build/render (modo LEITURA).
- Cobertura de `font-family` em CSS de features é amostral nos arquivos grandes de landing (140 ocorrências totais; listadas por arquivo, não auditadas linha a linha).
- Itens 8–10, 18, 30 do checklist de 100: sem fonte localizada (conforme `S04-matriz-100-itens.md` §4) — **NÃO VERIFICADO**.
- `docs/design/TOKEN-AUDIT.md` é fotografia de 2026-09-30; revalidação do estado atual dos tokens voice-hub registrada em `S02-escala-geometria.md` §4.
