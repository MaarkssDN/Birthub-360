# S02-ADR-HIERARQUIA-TITULOS — ADR de Hierarquia Semântica de Títulos e Acentos Neon AA-safe

- **Missão:** B360-MISSAO-AURORA-UNITY-001 · Onda AU-O01 (Fase 0) · Slot AU-O01-S02
- **Executor:** Agente 39 — Tina · **Data:** 2026-12-04 · **Modo:** DOC
- **Base:** branch `onda-037-catalogo-21-c1` @ `4a0c45071a92fa4abe3e960ae00a64c83369c59a`
- **Autoridades:** `identidade-visual/v2/FONTE-DE-VERDADE.md` (§3 paleta, §5 linguagem); briefing do slot ("H1 Neon/gradiente ou ink com acento validado; H2/H3 semânticos, H4–H6 ink; hero expressivo; dados sem glow; WCAG 2.2 AA"); `globals.css` como autoridade técnica vigente.
- **Status:** PROPOSTA DOCUMENTAL — descreve a hierarquia-alvo e o delta vs. implementação atual. Não altera CSS.

---

## 1. Contexto

O briefing da missão define a hierarquia de títulos alvo. A implementação atual (`globals.css`) aplica uma regra uniforme a **todos** os headings — Sora + cor de título neon/AA, nunca ink — e proíbe utilitários de texto branco/preto em headings. Este ADR reconcilia os dois planos e propõe a hierarquia semântica H1–H6 com acentos Neon validados para WCAG 2.2 AA nos dois temas.

## 2. Hierarquia-alvo proposta (decisão a ratificar)

| Nível | Família | Cor | Acento permitido | Fundamento |
|---|---|---|---|---|
| **Hero/Display** (fora de h1–h6 ou h1 de página de marketing) | Sora 700/800, tracking `-0.02em` (ou `-0.03em` conforme `--lux-tracking-hero`) | gradiente de assinatura `--grad-brand` (`135deg #00D4FF→#FF2D9B→#FFC107`) ou `--title-color-default` | Sim — gradiente/Neon integral; expressivo | FONTE §3 gradientes; "hero expressivo" |
| **H1** | Sora 700 | Neon (`--title-color-default`) **ou** `--ink` com acento validado (ex.: marcador/kicker na cor de marca) | Sim — Neon ou ink+acento | Briefing do slot; FONTE §4 |
| **H2** | Sora 600–700 | `--ink` semântico (texto primário) | Opcional: underline/acento lateral na cor de página (`--card-accent`/`data-page-accent`) | "H2/H3 semânticos" |
| **H3** | Sora 600 | `--ink` | Opcional: mesmo mecanismo de acento | idem |
| **H4–H6** | Sora 600 (tamanho `--text-h4..h6`) | `--ink` (texto primário) | Não — rótulos discretos | "H4–H6 ink" |
| **Subtítulos** (`p` adjacente a heading, `[class*="subtitle"]`, `[data-slot="description"]`) | Inter | `--ink-2`/`--subtitle-color-default` conforme AA | Não | Estado atual já policia (ver §3) |
| **Dados/métricas** | IBM Plex Mono + `tabular-nums` | `--ink`/`--ink-2` | Não — "dados sem glow" | FONTE §4; `03-design-system/README.md:88` |

**Regras transversais propostas:**
1. Cor de título nunca `#FFFFFF`/`#000000` puros — usar tokens `--ink`, `--title-color-*`, gradientes oficiais (consistente com FONTE §3 e policing vigente).
2. Acento Neon em texto deve usar os tons **já validados por tema**: dark = cores `--color-heading-*` canônicas (`#00D4FF/#FF2D9B/#FFC107/#8B7DFF`); light = derivadas AA (`--color-heading-*` em `birthhub360.css:122-128`: cyan≈`#0369A1`-mix, gold `#D97706`, pink `#D91B7C`, iris mix escurecido). Nunca aplicar hex neon cru em texto claro — `official-identity.css:267-315` já remapeia utilitários crus (`text-[#00D4FF]` etc.) para tons AA no light.
3. Gradiente de títulos (`--grad-brand`, `.neon-gradient-title`/`.text-gradient-brand`) reservado a Hero/H1 de impacto; em light, validar contraste do ponto mais claro do gradiente sobre `--color-background #F4F7FB` antes de uso amplo — o segmento `#FFC107` é o de maior risco; **NÃO VERIFICADO** por medição formal (sem execução de ferramenta de contraste nesta onda — modo DOC).
4. Glow (`--glow-*`, `0 0 24px rgba(...,0.45)`) permitido em H1/hero e CTAs; **proibido em dados, tabelas e H4–H6** ("dados sem glow"). `.neon-gradient-title` hoje carrega `drop-shadow(0 0 20px rgba(0,212,255,0.35))` (`globals.css:1159-1165`) — aceitável para display; não estender a níveis inferiores.
5. `prefers-reduced-motion` não afeta cor/tipografia; manter títulos estáveis (sem animação de gradiente em texto — nenhuma evidência de implementação; **NÃO VERIFICADO** se existe em design-lab).

## 3. Estado atual vs. alvo — delta documentado (NÃO corrigido)

**Implementação vigente (`globals.css`):**
- `globals.css:1096-1118`: **todos** os `h1–h6`, `[role="heading"]`, `.font-display`, `[class*="title"]` recebem `font-family: var(--font-brand-display)` (Sora) e `color: var(--title-color-default)`.
- `globals.css:1866-1990` ("Brand title/subtitle policing"): fora de `@layer`, força display font em headings e **reescreve qualquer utilitário de cor** (`.text-white`, `.text-ink`, `.dark:text-white`, `.text-gray-900` etc.) para `--title-color-default`; variações autorizadas apenas `.neon-title-{gold,pink,blue}`/`.text-{gold,pink,neon-blue}`; subtítulos forçados a `--subtitle-color-default`.
- `globals.css:574-578` (dark): `--title-color-default #00D4FF`, pink `#FF2D9B`, gold `#FFC107`, `--subtitle-color-default #70D6FF`.
- `globals.css:376-380` (light `:root`): `--title-color-default #0369A1`, pink `#D91B7C`, gold `#B45309`, `--subtitle-color-default #0369A1` — tons AA já divergentes do neon cru, coerentes com a camada semântica da FONTE §3.
- `official-identity.css:475-486`: dentro de `.bh-platform-card`, headings → `--title-color-default` e subtítulos → `--subtitle-color-default`; `[data-page-accent]` e `.bh-platform-card` também forçam headings a `var(--ink)` (linhas 158-165) — **exceção parcial** onde ink já vence em cards de plataforma.
- `birthhub360.css:252-258`: acentos por `data-accent` (`cyan/blue/gold/pink/iris/success/danger`) via `--bh-accent` — mecanismo existente compatível com "acento validado".

**Delta vs. hierarquia-alvo:**
| Item | Atual | Alvo do slot | Classificação |
|---|---|---|---|
| H4–H6 | Sora + cor de título neon/AA (policing proíbe ink) | ink | **Conflito normativo** — requer decisão/alteração em fase autorizada (propriedade Agente 03) |
| H2/H3 | Sora + `--title-color-default` | ink semântico + acento opcional | Parcial — hoje colorido; alvo ink |
| H1 | Sora + cyan (dark)/`#0369A1` (light) | Neon ou ink+acento; gradiente permitido | Parcial — gradiente existe como utilitário, não como default |
| Hero | sem token `--text-display` dedicado | expressivo, gradiente | Lacuna de token |
| Subtítulos | forçados a `--subtitle-color-default` | `--ink-2` AA | Convergente (ambos ≠ branco/preto) |

**Interpretação (hipótese, não fato):** o policing atual implementa a regra "títulos nunca branco/preto" da DESIGN-LANGUAGE.md §2 ("Regra Mandatória… h1 ao h6 devem usar cores neon… nunca branco ou preto") — ou seja, o CSS codificou a regra da era anterior. A nova hierarquia do slot (H4–H6 ink, H2/H3 semânticos) **substitui** essa regra para os níveis inferiores, mantendo a proibição de branco/preto puro. Isso é uma mudança de comportamento visual que **só pode ocorrer em fase autorizada** — este ADR apenas formaliza a decisão proposta.

## 4. Riscos

1. **Conflito de cascata:** o bloco de policing não-layered (`globals.css:1881-1990`) vence utilities; introduzir "H4–H6 ink" exigirá exceção explícita no próprio bloco (ex.: seletor que exclua h4–h6 da regra de cor ou adicione override `--title-color-default: var(--ink)` para h4–h6). Sem isso, qualquer `text-ink` em h4–h6 continuará sendo reescrito — risco de implementação mal-sucedida se feito sem ajustar o policing. **Recomendação para AU-O06:** tratar policing e hierarquia na mesma alteração atômica.
2. **Contraste do gradiente em light:** não medido nesta onda (modo DOC, sem ferramenta de contraste executada). Antes de liberar `.neon-gradient-title`/`.text-gradient-brand` em light, validar o pior ponto do gradiente (`#FFC107` sobre `#F4F7FB` ≈ risco; estimativa **NÃO VERIFICADA**). Mitigação possível: variante de gradiente light com tons `--color-heading-*` dark-mode (que já são AA: cyan≈`#0369A1`, pink `#D91B7C`, gold `#D97706`).
3. **`text-shadow`/drop-shadow em títulos:** `.neon-gradient-title` usa `drop-shadow` — em forced-colors/high-contrast pode gerar artefato; verificar em AU-O12 (sweep a11y) com `forced-colors`.
4. **Documentos divergentes** (ver `S02-DIVERGENCIAS-DOCUMENTAIS.md`) podem induzir implementação fora do alvo — mitigado pela marcação de superação proposta.
5. Itens 8–10, 18 e 30 do checklist de 100 permanecem **NÃO DETALHADOS** — fonte original não localizada no repo (ver handoff T05/T07). Nenhum conteúdo foi inventado.

## 5. Critérios de aceite deste ADR

- [x] Hierarquia H1–H6 + hero + dados proposta com família, cor e regra de acento.
- [x] Regras AA-safe por tema documentadas com evidência dos tokens existentes.
- [x] Delta implementação×alvo descrito com arquivo:linha; nenhuma linha de CSS alterada.
- [x] Riscos e dependências de fase futura registrados (AU-O06 tipografia; AU-O12 a11y/forced-colors).
- [ ] Ratificação do Agente 00 e deliberação humana sobre H4–H6 ink vs. regra vigente — pendente.
