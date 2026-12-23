# FONTE DE VERDADE — Identidade Visual Birth Hub 360° V2.0
**Status:** decisões pinadas pelo usuário em 2026-11-13 (missão mestre), reconciliadas com as deliberações humanas D1–D12 homologadas em 2026-11-19 (`.agents/runs/00-deliberacoes-humanas-genesis-brand-system-20261119.md`) e com a aprovação da matriz de precedência em 2026-12-12. Hierarquia normativa: (1) D1–D12 + decisões humanas posteriores; (2) este documento; (3) manuais oficiais de `identidade-visual/`; (4) `identidade-visual/brand-system/`; (5) `DESIGN.md` e docs operacionais; (6) skills/instruções/referências. `src/styles/globals.css` é a autoridade técnica dos tokens em execução e deve refletir o homologado. O sistema V2 é **Referência Arquitetural Avançada** (D9) — não é regra de runtime por si só.
**Escopo:** somente documentação e demonstração em `identidade-visual/v2/`. Nada aqui altera a plataforma real.

## 1. Nome e grafia
- Grafia institucional oficial e canônica (D1, homologada em 2026-11-19): **Birth Hub 360°** (com espaço e símbolo de grau `°`, U+00B0).
- Identificadores técnicos permanecem estáveis: slugs de repositório, pacotes, variáveis e branches usam `birthub-360`/`birthhub360`; isso não é grafia institucional.

## 2. Posicionamento (fixado pelo usuário)
> **Birth Hub 360° — Sistema Operacional de Inteligência Comercial, impulsionado por IA e Revenue Intelligence.**

PRODUCT.md descreve "Sistema Operacional de Revenue Intelligence" — convergente; a formulação do briefing prevalece nos documentos V2.

## 3. Paleta Neon Oficial (fixada)
| Token | Hex | Papel |
|---|---|---|
| Azul Neon | `#00D4FF` | marca primária, halos, CTAs frios |
| Rosa Neon | `#FF2D9B` | energia, conversão, gradientes |
| Dourado | `#FFC107` | métricas, metas, avisos quentes, elemento 360° |
| Íris | `#8B7DFF` | IA, copiloto, agentes |
| Dark | `#0D0D0D` | fundo canônico dark |
| Light | `#F4F7FB` | fundo canônico light |

Regras fixadas: não neutralizar neon; não substituir por pastéis; gradientes de assinatura conforme DESIGN.md (`135deg #00D4FF→#FF2D9B→#FFC107`; CTA `#FF2D9B→#00D4FF`; anel cônico 360°; glows `0 0 24px rgba(...,0.45)`); contraste WCAG 2.2 AA inegociável. **Regra cromática de títulos/subtítulos (ampliada, redesign 2026-12-07): nenhum título ou subtítulo preto, branco, quase-preto ou quase-branco em nenhum tema** — claro: azul-petróleo `#0E7490`, violeta profundo `#6D28D9`, magenta escuro `#A21CAF`, âmbar queimado `#92400E`, íris `#5F56AA`; escuro: ciano `#00D4FF`, íris `#8B7DFF`, rosa `#FF2D9B`, dourado `#FFC107` (Neon C02); subtítulos no escuro um degrau mais claro do mesmo matiz (`#67E8F9`/`#A78BFA`/`#F472B6`/`#FCD34D`). Todos os pares AA ≥4,5:1 medidos contra a superfície real onde renderizam (claro `#FFFFFF`/`#F4F7FB`; escuro `#14141A`/`#0D0D0D`/`#1F1F28`). Tokens canônicos: `--title-color-*`/`--subtitle-color-*` em `src/styles/globals.css` (+ utilities `text-title-*`/`text-subtitle-*`); origem corrigida em `src/styles/official-identity.css` (`[data-page-accent]`/`.bh-platform-card` herdam `--title-color-default`, não `--ink`); `CardTitle` (V1) usa `text-title-default`. Texto de corpo segue os tons de superfície/texto dos tokens existentes; dark/light mode documentados.

**Canvas light ratificado (D7):** `#F4F7FB`. `#F8FAFC` é resíduo legado (sobrevive apenas como superfície de código, ex. `--palette-code-bg`), não canvas. Tons adaptados AA para light mode (`#0284C7`, `#D91B7C`, `#D97706`, `#7C3AED`) são a camada semântica sobre a paleta de marca fixa.

## 4. Tipografia (fixada)
- **Sora** — display/títulos (pesos 400/600/700/800, tracking -0.02em)
- **Inter** — interface (font-feature-settings "cv05","cv11","ss01", tracking -0.012em)
- **IBM Plex Mono** — dados, métricas, logs, código

## 5. Linguagem visual
"Neon Editorial Cinematic": grafismos 360°, composição editorial, profundidade, glow, sem fotografias humanas genéricas. N1 Final Candidate é referência criativa, não fonte automática de regras.

## 6. Arquitetura de produto
Hub Central + Workspaces Modulares + Assistentes Globais. 11 módulos: P01–P08 (oito pilares) + M09–M11 (complementares). Um único Design System com identidade contextual por módulo — nunca 11 sistemas incompatíveis.

## 7. Motion System
Dois níveis homologados (D11): **Comercial** (monumental, cinematográfico, alto impacto — landing/marketing/onboarding/showcases) e **Operacional** (sofisticada, funcional, rápida, discreta — workspaces; durações de **100–250ms**). `prefers-reduced-motion` obrigatório. Framer Motion é a lib padrão do produto (`src/lib/motion.ts`).

## 8. Personagens
29 personagens visuais oficiais em `identidade-visual/birthhub360/characters/` e copiados em `v2/assets/characters/` (aegis, anchor, apex, aria, axiom, beacon, cipher, core, echo, forge, harbinger, helm, ledger, meridian, nexus, oracle, orbit, pledge, relay, scope, scout, seal, spark, sudo, tempo, tracker, tribunal, vanguard, vox — SVGs). NÃO confundir com os agentes técnicos nem com os 11 módulos (a contagem de agentes diverge entre fontes: 20 personagens-agente no catálogo, 24–26 citados em docs — decisão pendente do 00). Assets preservados; sem redesenho.

## 9. Logo
Assets oficiais em `identidade-visual/birthhub360/logos/` (icone, horizontal, simbolo — SVG), espelhados em `public/brand/`. Não redesenhar, não alterar o logotipo original. **Área de proteção mínima: 30%**; dimensões mínimas: **logo horizontal 140×24px**, **símbolo isolado 32×32px** (D10). A variante legada `orbit5` está `@deprecated` (D8); `birthub-360-assets/` é acervo legado, não fonte oficial.

## 10. Limites
Não aplicar nada à plataforma real (landing, login, workspaces, auth, DB, integrações intocados). Sem migrations, merges, pushes, deploys. Materiais anteriores preservados.

> **Decisão 007 Genesis (2026-12-12, decisor técnico permanente):** `redViolet` canônico é `#8B5CF6` (alinhado a `--red-violet` em `globals.css`); `#FF2D9B` é apenas o rosa neon, não alias. Íris `#8B7DFF` é token separado (`--iris`/`colors.iris`). Semânticos crus (`success`/`warning`/`danger`/`info`) são só gráfico/badge/fundo; texto usa os derivados AA oficiais `--color-*-active`.
