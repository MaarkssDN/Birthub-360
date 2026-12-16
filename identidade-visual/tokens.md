# Manual de Design Tokens — Birth Hub 360° (identidade Neon homologada)

**Proprietária:** Agente 39 · Tina (Marca, Ativos e Documentação de Produto)
**Governança de componentes/tokens em execução:** Agente 33 · Célia (onda 03)
**Última atualização:** 2026-12-12 (ondas 01–02 da consolidação Genesis)

> Este manual substitui a versão anterior, que normatizava indigo/slate
> (`bg-indigo-600`, `slate-950/900`) contra a paleta Neon homologada. Aquela
> norma está revogada: nenhum componente novo deve usá-la como autoridade.
>
> Hierarquia normativa: (1) deliberações humanas D1–D12 (2026-11-19) e
> decisões posteriores; (2) `identidade-visual/v2/FONTE-DE-VERDADE.md`;
> (3) manuais oficiais de `identidade-visual/`; (4)
> `identidade-visual/brand-system/`; (5) `DESIGN.md` e docs operacionais;
> (6) skills/instruções/referências.
>
> Autoridade técnica dos tokens em execução: `src/styles/globals.css`
> (Tailwind CSS v4, `@theme` CSS-first), que deve refletir o homologado.
> Espelhos de marca: `identidade-visual/birthhub360/tokens/*`
> (css/json/ts), `src/styles/official-identity.css` e `src/config/brand.ts`.
> Divergência entre este manual e o runtime é defeito a reconciliar na
> onda 03 (Célia), não licença para inventar valor novo.

## 1. Paleta Neon ratificada

| Papel | Hex | Uso |
| :--- | :--- | :--- |
| Ciano Neon | `#00D4FF` | Marca primária, halos, CTAs frios |
| Rosa Neon | `#FF2D9B` | Energia, conversão, gradientes |
| Dourado | `#FFC107` | Métricas, metas, elemento 360° |
| Íris | `#8B7DFF` | IA, copiloto, agentes |
| Fundo escuro | `#0D0D0D` | Canvas dark canônico |
| Fundo claro | `#F4F7FB` | Canvas light canônico (D7; `#F8FAFC` é resíduo legado, só superfície de código) |

Gradientes de assinatura: títulos `135deg #00D4FF → #FF2D9B → #FFC107`;
CTA `#FF2D9B → #00D4FF`; anel cônico 360°; glows `0 0 24px rgba(...,0.45)`.
Não neutralizar o Neon nem substituí-lo por pastéis. Tons adaptados AA do
tema claro (`#0284C7`, `#D91B7C`, `#D97706`, `#7C3AED`) são a camada
semântica sobre a paleta fixa.

## 2. Superfícies e texto

- Canvas: `#0D0D0D` (escuro) / `#F4F7FB` (claro).
- Cards: `#14141A` (escuro) / `#FFFFFF` (claro).
- Nenhum título ou subtítulo preto, branco, quase-preto ou quase-branco em
  nenhum tema: usar os tokens `--title-color-*`/`--subtitle-color-*` de
  `globals.css` (Neon C02), com pares AA ≥ 4,5:1 medidos contra a
  superfície real.
- Texto corrido segue os tokens semânticos de superfície/texto vigentes;
  hex cru só onde não existe CSS (canvas, PDF, e-mail), e mesmo aí vindo
  de `BRAND.colors`.

## 3. Tipografia

- **Sora** — display/títulos (400/600/700/800, tracking `-0.02em`).
- **Inter** — interface (`font-feature-settings: "cv05","cv11","ss01"`,
  tracking `-0.012em`).
- **IBM Plex Mono** — dados, métricas, logs, código.

## 4. Marca e ativos

- Grafia institucional: **Birth Hub 360°** (D1); identificadores técnicos
  `birthub-360`/`birthhub360` preservados.
- Logos mestres: `identidade-visual/birthhub360/logos/` (espelho em
  `public/brand/`). Proteção mínima **30%**; logo horizontal mínimo
  **140×24px**; símbolo mínimo **32×32px** (D10).
- **29 personagens** visuais oficiais em
  `identidade-visual/birthhub360/characters/` (9 pilares + 20 agentes);
  contagem de agentes operacionais é independente e expansível (D2).
- `birthub-360-assets/` é acervo legado; `docs/brand-system/` é duplicação
  descontinuada; o sistema V2 é Referência Arquitetural Avançada (D9).

## 5. Motion, acessibilidade e regras de uso

- Motion operacional: **100–250ms**, sóbrio; motion comercial: alto
  impacto (landing/onboarding/showcases) — D11. `prefers-reduced-motion`
  obrigatório.
- WCAG 2.2 AA inegociável: contraste mínimo 4,5:1 para texto normal e
  3:1 para elementos gráficos/texto grande; foco visível obrigatório
  (`focus-visible:ring-2` ou equivalente tokenizado).
- Proibido valor arbitrário novo (`bg-[#123456]`, `text-[13px]`) onde
  existe token semântico; token novo nasce em `globals.css`/`@theme` com
  espelho de marca, nunca só num componente.

> **Decisão 007 Genesis (2026-12-12, decisor técnico permanente):** `redViolet` canônico é `#8B5CF6` (alinhado a `--red-violet` em `globals.css`); `#FF2D9B` é apenas o rosa neon, não alias. Íris `#8B7DFF` é token separado (`--iris`/`colors.iris`). Semânticos crus (`success`/`warning`/`danger`/`info`) são só gráfico/badge/fundo; texto usa os derivados AA oficiais `--color-*-active`.
