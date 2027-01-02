# Tokens de acento por papel — ciano / rosa / dourado (33 Célia)

Camada que aposenta o **roxo genérico fora da paleta** (`violet` em 142 arquivos,
`purple` em 68 — inventário de 2027-01-02) sem find-replace cego: cada uso de
roxo cumpre um papel, e o papel vira token em `brand-accents.css`.

| Papel | Token | Cor | Substitui roxo em… |
|---|---|---|---|
| Primário | `--accent-primary` (+`-text/-soft/-border/-on`) | ciano `#00d4ff` | CTA, link, foco, estado ativo, acento de navegação |
| IA | `--accent-ai` | rosa `#ff2d9b` | copiloto, sinal de IA, "cor de IA" (era violet/purple) |
| Destaque | `--accent-highlight` | dourado `#ffc107` | premium, medalha, métrica-herói, destaque |
| Gráfico | `--chart-accent-1..5` | escala derivada | série categórica roxa (legenda não depende só de cor) |

Regras: **texto usa `-text`** (neon cru reprova AA no tema claro); base é
superfície/decoração; texto sobre sólido neon usa `-on` (escuro, nunca branco).
Fontes de marca **Sora + Inter + IBM Plex Mono** não são tocadas por esta camada.

## Integração (1 linha — handoff, fora do escopo desta frente)

Em `src/styles/globals.css`, após `@import "./motion-v2.css";`:

```css
@import "./tokens/brand-accents.css";
```

Sem esse import os tokens existem mas **não são carregados** — por isso esta
entrega é a camada + mapa + teste, e a troca nos componentes é dos donos (§15).

## Mapa de substituição (revisar caso a caso, não sed global)

| Padrão atual | Novo |
|---|---|
| `text-violet-*` / `text-purple-*` em IA/copiloto/sinal | `text-accent-ai-text` |
| `bg-violet-*/10` (badge/chip IA) | `bg-accent-ai-soft` + `text-accent-ai-text` + `border-accent-ai-border` |
| roxo em CTA/link/foco/ativo | `*-accent-primary` / `text-accent-primary-text` |
| roxo em premium/destaque | `*-accent-highlight` / `text-accent-highlight-text` |
| `from-violet-* to-purple-*` | sólido do papel; gradiente ciano→rosa só em CTA primário/estado ativo |
| acento de módulo (`tabMeta`, `product-modules`) | um dos 3 papéis, ou `--accent-<modulo>` nomeado e justificado (decisão 30 Violeta/39 Tina) |
| série de gráfico roxa | `chart-accent-1..5` |

Tokens legados (`--iris`, `--accent-violet`, `--nav-c-violet`, `--title-color-violet`)
**não** são sobrescritos aqui: migram com revisão visual do dono, tela a tela.

## Trava sugerida (CI/lint de design, dono: 33 + 94 Tess)

Falhar se `violet-`/`purple-`/`#8b5cf6`/`#a855f7` reaparecer em `src/`
(exceção só com comentário `accent-justificado: <motivo>`). Sem trava, o roxo
volta por copy-paste de componente. Allowlist inicial = arquivos ainda não
migrados, encolhendo por leva de dono — não ligar como bloqueio total antes
da migração, ou o CI nasce vermelho.
