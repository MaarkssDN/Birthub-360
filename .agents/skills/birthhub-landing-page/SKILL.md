---
name: birthhub-landing-page
description: Direção e checklist para superfícies Persuade do Birth Hub 360° (landing pages, WelcomeScreen pré-login, páginas institucionais/de apresentação) — estrutura de conversão, anti-AI-slop, performance budgets e motion cinematográfico Aurora. Use ao criar ou revisar qualquer página de marketing/apresentação fora do app autenticado.
---

# Landing Page — Birth Hub 360° (modo Persuade)

Superfícies: `src/features/landing/` (`landing360/`, `Landing360V2` — V2 preservado, reconciliar
com Aurora), `WelcomeScreen.tsx` (portal pré-login). O app autenticado é modo **Operate** —
não transforme dashboard em landing nem landing em dashboard.

## Estrutura de persuasão (consenso NN/g, Baymard, Unbounce)

Espinha dorsal canônica — diferencie-se por marca/voz, não por quebrar a estrutura:

1. **Headline de valor** (outcome, não nome do produto nem lista de features)
2. **Hero visual que mostra o produto EM USO/resultado** — não abstração 3D genérica
3. **Subheadline + benefícios** (benefícios > features; especificidade > tríades vazias)
4. **CTA primária acima da dobra** — inclusive em mobile; **uma única CTA primária**
5. **Prova social**: logos de clientes reais (nunca placeholder), depoimentos com números
   ("economizou 10h/semana" > "ótimo produto"), ratings, stats de caso

Regras de hero: sem navegação principal competindo (leak de conversão — links secundários
rebaixados ou removidos), headline legível no "blink test" (~2s), CTA de alto contraste,
contextual ao produto.

## Performance budgets (Core Web Vitals, p75)

- LCP ≤ 2.5s · INP ≤ 200ms · CLS ≤ 0.1 — validar com Lighthouse.
- Orçamento de dobra: hero image <100KB preload com `width`/`height` explícitos;
  acima-da-dobra <200KB; JS <200KB gzip; `font-display: swap` + `size-adjust`.
- Mídia: sem autoplay por conveniência estética; `preload` deliberado; recurso externo só
  após avaliar privacidade/CSP/rede (ver `performance` skill).

## Anti-AI-slop — tells nomeados (reprovação automática)

Qualquer um destes na superfície Persuave é defeito, salvo justificativa escrita:

- Gradiente roxo→azul/índigo→violeta (`#6366f1`→`#a855f7`) em hero/botões — o default
  estatístico dos modelos. **A paleta Neon (`#00D4FF`/`#FF2D9B`/`#FFC107`/`#8B7DFF`) é a
  única fonte**; o gradiente 360º completo é reservado a halo/borda/hero institucional.
- Glassmorphism em várias superfícies, blur decorativo, glow radial sem informação.
- 3 cards idênticos com ícone em círculo cinza "porque preenchem a tela".
- Badge-pills de categoria acima de cada seção; logos "trusted by" placeholder.
- Copy em tríades vazias ("Fast. Simple. Powerful."), emoji como ícone, fonte única sem
  hierarquia tipográfica, tudo centralizado sem motivo.
- Inter/Geist em todos os níveis sem decisão tipográfica — aqui a escala é Sora (display) +
  Inter (corpo) + IBM Plex Mono (dados), via tokens `--type-*`.

Lição estrutural: o modelo converge para o centro estatístico do treinamento — o diferencial
vem de **tokens e composição explícitos**, não do prompt. Toda tela Persuade precisa de uma
decisão de design identificável (ver `frontend-design` e regra #1 do CLAUDE.md).

## Motion — nível Comercial (cinematográfico)

Landing/auth/onboarding são as únicas superfícies autorizadas ao nível Comercial:
durações até ~1200ms, easing `cubic-bezier(.16,1,.3,1)`, reveals editoriais, transições
imersivas. Regras: nada pisca >3×/s; animação que não comunica estado/valor é removida;
`prefers-reduced-motion` zera transforms (cross-fade ~200ms em vez de slide/zoom);
animação nunca bloqueia input nem atrasa a CTA.

## Hierarquia de CTA

- CTA específica e imperativa ("Começar agora" > "Saiba mais"); verbo + objeto.
- Uma CTA primária por viewport; secundárias visualmente rebaixadas.
- Urgência/desconto somente quando verdadeiro — nunca escassez falsa.
- Estados: hover/focus-visible/active/disabled/loading definidos; feedback <100ms no toque.

## Acessibilidade (modo Persuade não é exceção)

- Contraste ≥4.5:1 texto / ≥3:1 UI — neon como texto só via `--neon-text-*` validados;
  `text-on-brand` sobre superfície de marca (branco sobre brand = 2.10:1, proibido).
- Hero image com `alt` que comunica o valor; se decorativa, `aria-hidden`.
- Teclado completa a jornada até a CTA; foco visível nunca coberto por sticky/header (WCAG 2.4.11).
- Alvos ≥24×24px (44px em touch); `prefers-reduced-motion` e `prefers-reduced-transparency` ok.

## Composição

- Exceção justificada (CLAUDE.md §5): hero centralizada é aceitável em WelcomeScreen/landing
  institucional — documentar o critério. Fora isso, prefira composição assimétrica com conteúdo
  real do produto (pipeline, IA, dados) em vez de mockup genérico.
- Densidade: prova social e demo do produto > espaço em branco decorativo; cada seção responde
  uma objeção real do ICP (área comercial que quer automatizar ponta a ponta).

## Checklist de saída

- [ ] Headline é outcome, não nome de produto; uma CTA primária acima da dobra (mobile incluso).
- [ ] Hero mostra produto em uso; prova social específica e real.
- [ ] Zero tells de AI-slop da lista acima (ou justificativa escrita por exceção).
- [ ] LCP/INP/CLS dentro do budget; imagem do hero com dimensões e preload.
- [ ] Motion no nível Comercial com reduced-motion respeitado.
- [ ] Contraste AA validado em light E dark; teclado completa até a CTA.
- [ ] Identidade vem dos tokens Aurora/Neon — nenhuma cor fora da paleta canônica.
