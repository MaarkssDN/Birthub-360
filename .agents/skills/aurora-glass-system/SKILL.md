---
name: aurora-glass-system
description: Implementação da camada Aurora Glass do Birth Hub 360° — taxonomia de 5 níveis de superfície, escala de Neon translúcido, tipografia semântica --type-*, Icon3D e fallbacks de vidro. Use ao criar ou revisar qualquer card, painel, modal, popover, topbar, rail ou uso de glassmorphism/blur/neon no app.
---

# Aurora Glass System — Birth Hub 360°

Fontes canônicas: `docs/design/AURORA-GLASS-V3.md`, `docs/design/AURORA-GLASS-V3.2-PLANO.md`,
`docs/design/identidade-unificada/02-ARQUITETURA-IDENTIDADE-E-TOKENS.md` (status NO-GO até
homologação — implemente conforme o plano, não invente variações). Paleta Neon é **imutável**.

## Princípio

O vidro é **infraestrutura de superfície, não decoração**. Cada nível de transparência tem função.
Proibido visual "gamer": glow infinito, scan loops, arco-íris, branco puro `#FFF` dominante.

## Taxonomia de superfícies (5 níveis — não inventar níveis novos)

| Nível | Superfície | Blur | Opacidade | Uso |
|---|---|---|---|---|
| Fundo | `.bh-app-canvas` | — | — | aurora radial ambiente |
| Navegação | `.bh-module-rail`, `.bh-module-panel`, `.bh-topbar` | 32px | 68–78% | chrome fixo |
| Conteúdo | `.bh-platform-card`, `.aurora-glass` | 22px | 68–82% | cards, painéis |
| Flutuante | `.aurora-glass-pop` | 28px | 78% | modal, drawer, popover, toast |
| Destaque | `.aurora-halo-*`, `.aurora-kpi` | — | — | hero, CTA, KPI hairline |

Regras duras:
- **Vidro-sobre-vidro proibido sem ≥1 nível de separação de blur.**
- `backdrop-filter` tem custo real (FPS no Android/Capacitor): nunca em itens de lista repetidos;
  `will-change` só no hover; `data-perf="low"` desliga blur/tilt contínuo.
- Vidro nunca sobre texto corrido denso (tabelas, artigos, formulários longos) — usar o nível
  Conteúdo como piso; texto longo exige superfície ≥72% opaca ou fallback sólido.

## Escala de Neon translúcido (texto)

| Intensidade | Definição | Uso permitido |
|---|---|---|
| `neon-100` | `--neon-text-*` | títulos display (`--type-display`) |
| `neon-200` | `color-mix(neon 65%, ink)` | headings de card |
| `neon-300` | `color-mix(neon 45%, ink-2)` | subtítulos com tint |
| `neon-400` | `color-mix(neon 30%, ink-2)` | links/estados sutis |
| `neon-solid` | cor canônica pura (`#00D4FF` etc.) | **APENAS** fills/bordas — nunca texto corrido |

- Neon-text é "aveludado" (mistura ~76–80% com `--color-text-primary`) — o hex puro como texto
  pode falhar AA; valide cada par foreground/background em light E dark (≥4.5:1 texto, ≥3:1 UI).
- Derivações via `color-mix()` sobre tokens — nunca hex novo. Nenhum arquivo fora de L1
  (`identidade-visual/birthhub360/tokens/`) declara paleta.

## Tipografia semântica (v3.2)

Use as utilities `.type-display|heading|subtitle|body|kpi|meta|link|active` (e `--type-code`
IBM Plex Mono para dados) em vez de `text-white`/`text-slate-*` remapeados:

- `#F8F9FF` é topo da escala display em dark — **não** é "texto padrão"; corpo é `--ink-2`.
- Títulos/subtítulos nunca em branco/preto puro (C04); no light, neon puro não atinge AA sobre
  `#F4F7FB` — usar derivadas escuras (já calibradas, ≥5.4:1).
- Migração é progressiva por feature — não big-bang; não reescrever telas fora do escopo.

## Icon3D (`src/components/icons/Icon3D.tsx`)

- CSS puro (sem WebGL): poço `.aurora-icon-well` + `.icon-3d`, tons
  `cyan|pink|gold|iris|ok|warn`, escalas `sm/md/lg/xl`.
- **Aplicação seletiva**: wells de módulo, KPIs de destaque, empty states, hero — nunca em todos
  os ícones. Ícones comuns continuam Lucide.
- v3.2: translucidez via `color-mix`, reflexo especular `::before` 145°, `:active` scale(0.96),
  fallback `@supports not (filter: drop-shadow)`.

## Fallbacks obrigatórios

```css
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  /* superfície vira var(--surface) opaco — background sólido PRIMEIRO, blur como upgrade */
}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) { /* idem */ }
```

Padrão de implementação: declare o fundo sólido legível primeiro; `backdrop-filter` entra como
progressive enhancement — nunca o contrário.

## Motion (L6 — dois níveis)

- **Comercial** (cinematográfico, até ~1200ms, easing `cubic-bezier(.16,1,.3,1)`): somente
  landing, apresentação institucional, autenticação e onboarding.
- **Operacional** (≤300ms, feedback imediato): todo o app autenticado — animação nunca atrasa tarefa.
- `prefers-reduced-motion` zera tilt/transforms; runtime Framer Motion em `src/lib/motion.ts`,
  tokens L6 são a fonte de durações/easings. Fundir `motion-v2.*` no sistema único — proibido
  manter dois motion systems.

## Governança

- Um único Design System: primitivos V1 estilizados pela camada Aurora; V2 (`ui/v2`,
  `design-v2.css`) migra para tokens Aurora ou é aposentado — proibido manter três sistemas
  concorrentes ou variantes de card/botão fora do DS.
- Feature flags `design.*` são majoritariamente inertes — não assumir que "ligam" algo;
  verificar consumo real antes de usar.
- Evidências de aceite (E1–E11 do plano v3.2): dark+light, 390px mobile, antes/depois, contraste,
  axe-core, teclado, focus-visible, reduced-motion, Android/Capacitor, regressão visual, gates.
  **NO-GO até parecer independente (Agente 09/Silas).**

## Checklist de saída

- [ ] Superfície escolhida está na taxonomia de 5 níveis (não inventei nível novo).
- [ ] Nenhum vidro-sobre-vidro sem separação de blur; blur fora de listas repetidas.
- [ ] Texto corrido não está sobre neon puro nem sobre vidro de baixa opacidade.
- [ ] Par texto/fundo ≥4.5:1 validado em light E dark (pior caso de backdrop).
- [ ] Fundo sólido declarado antes do `backdrop-filter`; `@supports` + reduced-transparency ok.
- [ ] Icon3D só onde a regra de aplicação seletiva permite.
- [ ] Motion respeita o nível correto (comercial × operacional) e reduced-motion.
