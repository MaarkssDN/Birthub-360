# 02 — ARQUITETURA DEFINITIVA DA IDENTIDADE E DOS TOKENS

**Missão 1 · Etapa 02 (Arquitetura visual)** · 2026-11-27
Status: PROPOSTA de arquitetura — sujeita à Etapa 02 do roadmap e à
aprovação da tela piloto. Não autoriza implementação.

---

## 1. Princípios

1. **Uma fonte cromática**: tokens oficiais Neon são a ÚNICA origem de
   cores. Nenhum arquivo CSS paralelo pode definir paleta.
2. **Camadas, não substituição**: a arquitetura em 6 camadas permite
   evolução sem reescrever componentes (lição da v3.1: camada nova em
   vez de big-bang).
3. **Sem branco/preto puro em títulos e subtítulos** (C04) — tipografia
   semântica resolve isso por token, não por remap de classe.
4. **Derivações permitidas, nunca inventadas**: variações de contraste,
   transparência, estados semânticos e hierarquia derivam dos tokens
   oficiais via `color-mix()`/alpha — sempre documentadas e vinculadas.
5. **Dois mundos, uma linguagem**: experiência Comercial (cinematográfica)
   e Operacional (discreta) compartilham tokens; diferem em motion e
   densidade, não em identidade.

## 2. Arquitetura de tokens em 6 camadas

```
┌─────────────────────────────────────────────────────────┐
│ L1 · Tokens oficiais da identidade (IMUTÁVEL)           │
│    identidade-visual/birthhub360/tokens/birthhub360.css │
│    #00D4FF #FF2D9B #FFC107 #8B7DFF #0D0D0D #F4F7FB      │
│    + superfícies, ink, semânticos oficiais (#22C55E etc)│
├─────────────────────────────────────────────────────────┤
│ L2 · Camada de adaptação dos tokens oficiais            │
│    official-identity.css / aliases p/ Tailwind @theme   │
│    aliases existentes → convergir para L1, sem duplicar │
├─────────────────────────────────────────────────────────┤
│ L3 · Tokens semânticos de interface                     │
│    --surface-*, --ink-*, --border-*, --focus-*,          │
│    --type-* (tipografia semântica v3.2)                 │
├─────────────────────────────────────────────────────────┤
│ L4 · Tokens de componentes                              │
│    --glass-*, --depth-1..4, --neon-100..400/solid,       │
│    --icon-3d-*, raios, espaçamento, densidade            │
├─────────────────────────────────────────────────────────┤
│ L5 · Aurora Glass — linguagem de superfícies            │
│    src/styles/aurora-glass.css (taxonomia 5 níveis)     │
├─────────────────────────────────────────────────────────┤
│ L6 · Motion System                                      │
│    motion tokens unificados (comercial × operacional)   │
└─────────────────────────────────────────────────────────┘
```

### Reconciliação de arquivos CSS concorrentes (alvo)

| Arquivo | Destino proposto |
|---|---|
| `identidade-visual/birthhub360/tokens/birthhub360.css` | **Permanece** — L1 oficial |
| `official-identity.css` | **Permanece** como L2 (adaptação/aliases) — auditar duplicatas |
| `src/styles/globals.css` (Tailwind v4 `@theme`) | **Permanece** — ponte tokens→utilities; remover hex "Strategic Command Center" obsoleto |
| `src/styles/aurora-glass.css` | **Permanece** — L5 oficial de superfícies (evoluir p/ v3.2) |
| `src/styles/design-v2.css` | **Fundir ou aposentar** — tokens úteis migram p/ L3/L4; nunca fonte paralela |
| `src/styles/motion-v2.css` + `src/lib/motion-v2.ts` | **Fundir** no Motion System único (L6) |

**Regra de enforcement**: nenhum arquivo fora de L1 pode declarar
paleta; `verify:design-tokens` (gate CI proposto) detecta hex
hardcoded fora da paleta canônica e pares de contraste inválidos.

## 3. Tipografia semântica (v3.2 — substitui remap `text-white`)

Escala proposta (do plano v3.2, refinada):

| Token | Uso | Cor (dark / light) |
|---|---|---|
| `--type-display` | títulos de página | neon gradiente suave / derivada escura |
| `--type-heading` | títulos de card/seção | neon-text família do módulo / derivada |
| `--type-subtitle` | subtítulos | `--ink-2` azulado / `--ink-2` claro |
| `--type-body` | texto corrido | `--ink-2` / `--ink-2` — nunca branco puro |
| `--type-kpi` | indicadores numéricos | neon-dourado/ciano dessaturado |
| `--type-meta` | metadados/labels | `--ink-2` + IBM Plex Mono |
| `--type-link` | links | brand + underline-offset |
| `--type-active` | estados ativos/selecionados | neon-text + peso |
| `--type-code` | código/dados | IBM Plex Mono |

Regras:
- `#F8F9FF` sai do papel de "texto padrão" — reservado ao topo da
  escala display em dark; corpo converge para `--ink-2`.
- Light Mode usa **derivações escuras** dos tons Neon (já justificado em
  P-02: neon puro mede 1.5–3.2:1 sobre `#F4F7FB`; derivadas ≥5.4:1).
- Todo par foreground/background validado WCAG 2.2 AA (≥4.5:1 texto,
  ≥3:1 UI) — gate automatizado + checagem manual dos neon-text.
- Sem transparência excessiva em texto (alpha de texto ≥ ~0.87 ou token
  opaco equivalente).

## 4. Escala de Neon translúcido (intensidades)

| Intensidade | Definição | Uso permitido |
|---|---|---|
| `neon-100` | `--neon-text-*` (atual) | display |
| `neon-200` | `color-mix(neon 65%, ink)` | headings de card |
| `neon-300` | `color-mix(neon 45%, ink-2)` | subtítulos com tint |
| `neon-400` | `color-mix(neon 30%, ink-2)` | links/estados sutis |
| `neon-solid` | cor canônica pura | **APENAS** fills/bordas — nunca texto corrido |

## 5. Superfícies e profundidade (Aurora Glass — taxonomia de 5 níveis)

| Nível | Superfície | Blur | Opacidade | Uso |
|---|---|---|---|---|
| Fundo | `.bh-app-canvas` | — | — | aurora radial ambiente |
| Navegação | `.bh-module-rail`, `.bh-module-panel`, `.bh-topbar` | 32px | 68–78% | chrome fixo |
| Conteúdo | `.bh-platform-card`, `.aurora-glass` | 22px | 68–82% | cards, painéis |
| Flutuante | `.aurora-glass-pop` | 28px | 78% | modal, drawer, popover, toast |
| Destaque | `.aurora-halo-*`, `.aurora-kpi` | — | — | hero, CTA, KPI hairline |

Hierarquia: opacidade crescente + `--depth-*` crescente + borda mais
forte no flutuante. **Proibido vidro-sobre-vidro sem ≥1 nível de
separação de blur.** Novos níveis de acabamento (sólida / translúcida /
flutuante / interativa / destaque) são decididos por contexto
operacional do componente — documentados na matriz da Etapa 03.

## 6. Motion System unificado (L6)

Dois níveis (C08):

- **Comercial**: durações até `--dur-cinematic` (1200ms), easing
  `cubic-bezier(.16,1,.3,1)` (compatível com N1 Final Candidate),
  reveals editoriais, transições de página imersivas — **somente**
  landing, apresentação institucional, autenticação e onboarding.
- **Operacional**: `--dur-fast`/`--dur-base`, microinterações ≤300ms,
  feedback imediato — todo o app autenticado. Animação nunca atrasa
  tarefa.

Unificação: fundir `motion-v2.ts`/`motion-v2.css` em tokens L6 +
`src/lib/motion.ts` existente; `prefers-reduced-motion` zera
transforms/tilt; `data-perf="low"` (heurística
`hardwareConcurrency`/`deviceMemory`) desliga blur/tilt contínuo.

## 7. Iconografia

- **Icon3D** (CSS puro): poço `.aurora-icon-well` + `.icon-3d` com
  gradiente de poço, drop-shadows empilhados, tilt ±6°/translateY(-2px)
  no hover, `:active` scale(0.96). v3.2 adiciona: translucidez real via
  `color-mix`, reflexo especular direcional (::before 145°), fallback
  `@supports not (filter: drop-shadow)`.
- **Uso seletivo**: Icon3D em wells de módulo, KPIs de destaque, empty
  states e hero — NÃO em todos os ícones (regra da missão).
- **Biblioteca**: tons cyan/pink/gold/iris/ok/warn; scales sm/md/lg/xl;
  variantes semânticas; compatível dark/light; fallback shadow p/
  baixo desempenho. Manual dedicado na Etapa 09.
- **Preservados**: logotipo oficial e 29 personagens — não redesenhar.

## 8. Tokens a criar/reconciliar (checklist da Etapa 02)

- [ ] `--type-*` (10 tokens) + utilities `.type-*`
- [ ] Escala `--neon-100..400/solid`
- [ ] `--glass-*` (blur, opacidade, borda, scrim por nível)
- [ ] `--depth-1..4` (sombras multidimensionais frias)
- [ ] `--icon-3d-*` (poço, tons, escala)
- [ ] Motion tokens L6 (durações, easings, dois níveis)
- [ ] `--focus-*` (focus-visible consistente)
- [ ] Breakpoints, densidade, z-index (auditar se já existem em globals)
- [ ] Gate `verify:design-tokens` (hex fora da paleta + contraste)
