# AU-O01-S03 — Mapa de conflitos de identidade + Limites de alteração e critério de paridade Light/Dark

- **Missão:** B360-MISSAO-AURORA-UNITY-001 · Fase 0 · Slot S03 · MODO DOC
- **Executor:** 30 — Violeta · **Data:** 2026-12-04 · **Base:**
  `onda-037-catalogo-21-c1` @ `4a0c4507`
- **Natureza:** DIAGNÓSTICO — nenhuma linha abaixo foi corrigida;
  correções exigem slot autorizado + owner do arquivo.

---

## Parte 1 — T05: Mapa de conflitos de paleta e texto branco

### 1.1 Navy / azul-petróleo genérico (diverge de Dark `#0D0D0D` canônico)

Ocorrências verificadas (grep `navy|#0a1|#0f1|#0f2|#0d1|#071|#081`):

| Arquivo | Linhas (amostra) | Natureza |
|---|---|---|
| `src/features/landing/pages/Landing360.css` | 156–157 (`--landing-bg-secondary/card: #0f172a`), 488, 701, 733, 755, 760, 825–1037 (gradientes `#0f172a`→rgba escuros) | fundo de cards/seções — landing viva (`App.tsx` monta `Landing360`) |
| `src/features/landing/pages/LandingAdaptive.css` | 1838–1840 (comentário/footer `#0a162b`), 2652 (`#0a1b2f→#071525`), 2847, 3244, 3303, 3814–3899 | landing alternativa |
| `src/features/landing/pages/LandingRegenerationV4.css` | 151 (`#08162d/#0d1a32/#0a1730`), 393, 463, 766 (`#0f2342/#0a172d`), 971 (`#0a162b`), 1000 (`#0a1428`), 1528, 2303 | landing V4 |
| `src/features/landing/pages/Landing360Impeccable.css` | 33 (`--ink: #0f172a`) | landing Impeccable (sem rota — ver handoff 01 §Parte A) |
| `src/features/landing/pages/LandingConversionV5.css` | 51, 160, 249, 346 (`color:#0f172a`), 614, 622 (`#071322`) | landing conversão |
| `src/features/hub/hub-orbit.css` | 607 (`color:#0f172a`) | hub (frontend morto — handoff 01) |
| `src/components/CommercialJourneyStream.tsx` | 215, 266, 316, 346, 352, 406, 488 (`bg-[#121316]`, `text-white`) | componente raiz — fora de `features/landing`, ownership a escalar ao 00 |

**Diagnóstico:** o navy `#0f172a`/`#0a16xx`/`#0f23xx` é a "safra slate"
das landings e de componentes soltos — não é o Dark canônico `#0D0D0D`
nem a rampa `--lux-*`/`--color-*`. FONTE-DE-VERDADE §3 fixa Dark
`#0D0D0D`; handoffs Aurora proíbem "visual gamer" e navy genérico.
**Não verificado:** se alguma dessas landings é a renderizada em
produção além de `Landing360` (handoff 01 indica `Landing360` viva em
`/`, `/welcome`, `/login`; `Landing360Impeccable`/`LandingAdaptive`/
`RegenerationV4`/`ConversionV5` sem importador confirmado — tratar como
NÃO VERIFICADO até auditoria de rotas).

### 1.2 Âmbar genérico vs. Dourado Neon `#FFC107`

| Arquivo | Linhas | Nota |
|---|---|---|
| `src/styles/globals.css` | 230 (`--light-gold:#d97706`), 379 (`--title-color-gold:#b45309`), 742 (`--color-light-gold:#d97706`), 789 (`--color-warning:#f59e0b`) | tons **Light AA documentados** na própria fonte (`#D97706` canônico light, `globals.css:739`) — NÃO é conflito, é camada semântica prevista pela FONTE-DE-VERDADE §3 "atenção" |
| `src/styles/official-identity.css` | 100 (`color:#b45309`), 289–297, 495 (remaps `.text-[#F59E0B]`/`.text-amber-500` no light) | adaptador intencional de contraste — preservado |
| `src/features/landing/pages/Landing360.css` | 105–110, 203–238, 353–359, 1155–1211 (`#f59e0b/#d97706/#b45309/#fbbf24`, `!important`) | âmbar hardcoded na landing viva — **conflito real** com `#FFC107` canônico |
| `src/features/landing/pages/LandingAdaptive.css` | 1237, 1386, 1473, 1643, 2847, 3244, 3303, 3814–3899 | idem |
| `src/features/landing/pages/LandingRegenerationV4.css` | 246–248, 277, 2303 | idem |
| `src/features/voice-hub/components/tokens.ts` (+ `design-system/tokens.ts`, duplicado byte-a-byte) | `warning:#f59e0b`, `primary:var(--brand-color,#ff5618)` | divergência já auditada em `docs/design/TOKEN-AUDIT.md` — Montserrat, hex crus, quebra dark mode |
| `src/styles/luxury-tokens.css` | 30–33 (`--lux-neon-gold:#ffc107` + `--lux-gold-soft:#d4af37` etc.) | arquivo **órfão** (não importado por `main.tsx`) — candidato a reconciliação L1–L4 (handoff 01 decisão 6) |

### 1.3 Texto branco indiscriminado

- **497 ocorrências de `text-white` em 116 arquivos `.tsx`** sob `src/`
  (grep `text-white`; ex.: `src/components/ui/Button.tsx:18-39`,
  `src/components/Intelligence.tsx:376,687`,
  `src/components/feedback/EmptyState.tsx:38`,
  `src/components/CrmBoardToolbar.tsx:503`,
  `src/components/CommercialJourneyStream.tsx` — amostras verificadas).
- **735 ocorrências de `bg-white`/`bg-slate-9xx`/`text-slate-9xx` crus**
  (grep `bg-white|text-slate-9|bg-slate-9`) — boa parte legítima
  (`dark:` pairs), mas mistura com `text-white` sobre fundos de marca é
  o padrão que a v3.2 substitui por `.type-*`/`--neon-text-*`.
- Regra violável: FONTE-DE-VERDADE §3 "texto nunca branco/preto puro";
  SKILL.md "proibido `text-white`/`text-slate-*` remapeados — usar
  `.type-*`"; remap provisório `[data-page-accent]` da v3.1 existe só na
  branch `agente/30-aurora-glass-v32` (não no HEAD).
- **Cuidado:** nem toda ocorrência é defeito — `text-white` sobre
  gradiente de marca pode atingir AA; a migração `.type-*` é
  **progressiva por feature** (SKILL.md §Tipografia) — big-bang proibido.

### 1.4 Outras divergências registradas

- `identidade-visual/tokens.md` (doc "canônico" da Tina, 20/11/2026):
  prescreve `bg-indigo-600 text-white` como CTA primário e superfícies
  `bg-white dark:bg-slate-950` — **incompatível com Neon C02**;
  propõe reconciliação documental (owner: Agente 39; decisão: 00/humano).
- `src/components/ui/AuroraButton.tsx`: conic-gradient arco-íris
  hardcoded (`#ff7358,#f797c2,#00d4ff,#41e5c5,#ac82ff,#f7ae6b`, linhas
  40/48) + pill `#0b1117`/`#1a2634` (57) — paleta paralela, **zero
  importadores em `src/`**; relação com Aurora Glass não estabelecida.
- `luxury-tokens.css:51`: `--lux-font-mono` prioriza `"JetBrains Mono"`
  antes de `"IBM Plex Mono"` — diverge da tipografia fixada (e o arquivo
  é órfão).
- `official-identity.css:71-80`: no light, `--brand` forçado a
  `#0369a1` (azul genérico) — adaptador intencional documentado, mas
  fora da paleta Neon; tratar como camada semântica light a reconciliar
  na fonte (não "corrigir" sem deliberação).

---

## Parte 2 — T06: Limites de alteração e critério de paridade Light/Dark

### 2.1 Limites de alteração (vinculantes para qualquer fase futura)

**PROIBIDO em qualquer slot desta missão sem autorização expressa:**

1. Alterar `src/**`, CSS, tokens, componentes, dependências, CI —
   modo DOC/LEITURA das Fases 0/0.1.
2. Editar `identidade-visual/**` (owner: Agente 39/Tina) e
   `src/styles/**`, `src/components/ui/**`, `tailwind.config` (owner:
   Agente 33/Célia) sem handoff formal do proprietário.
3. Reescrever, "melhorar" ou fundir cegamente: `globals.css` (@theme),
   `official-identity.css`, `luxury-tokens.css`, `design-v2.css`,
   `motion-v2.css`, `aurora-glass.css` (em qualquer branch), docs
   `identidade-unificada/00–08`.
4. Criar hex novo fora de L1 (`identidade-visual/birthhub360/tokens/`);
   derivar variações via `color-mix()` sobre tokens.
5. Neutralizar neon, trocar por pastéis, usar `#FFF`/branco puro como
   texto, criar terceiro motion system ou variante de card/botão fora
   do DS.
6. Remover/apagar artefatos divergentes (navy/âmbar/`text-white`,
   ilha V2, `feedback/*`, branches de preservação) — tudo é diagnóstico
   para deliberação, não ordem de poda.
7. Commit/push/merge/deploy sem OK expresso da Tess (94) e gate da onda.
8. Apagar ou reescrever itens `[PENDENTE]` da FONTE-DE-VERDADE —
   reconciliar **na fonte**, nunca inventar (itens 8–10, 18 e 30 do
   checklist de 100 seguem NÃO detalhados até deliberação humana).

**PERMITIDO (este slot já exerceu):** criar Markdown novo em
`.agents/runs/aurora-unity/` e `.agents/handoffs/`; leitura irrestrita;
comandos git de leitura.

### 2.2 Critério de paridade Light/Dark (checklist de aceite futuro)

Todo componente/superfície tocado por fase futura deve satisfazer,
**simultaneamente nos dois temas**:

| # | Critério | Referência |
|---|---|---|
| P1 | Par texto/fundo ≥ **4.5:1** (texto normal) e ≥ **3:1** (texto grande/UI) — medido no **pior caso de backdrop** (vidro translúcido sobre aurora/fundo colorido) | WCAG 2.2 AA; SKILL.md checklist; evidência E-matriz do plano v3.2 |
| P2 | Neon-text usa derivadas `neon-100..400`/`--neon-text-*` (aveludadas); **hex neon puro nunca como texto corrido** em nenhum tema | SKILL.md §Escala de Neon; FONTE-DE-VERDADE §3 |
| P3 | Fundo canônico respeitado: Dark `#0D0D0D`, Light `#F4F7FB`; superfícies via `--surface*` tokens — nenhum hex de fundo hardcoded | FONTE-DE-VERDADE §3; `globals.css` `:root`/`.dark` |
| P4 | Light mode usa rampas semânticas AA (`#0284C7`-family/`#D97706`-family documentadas em `globals.css:739-742`) — não neon puro sobre `#F4F7FB` | FONTE-DE-VERDADE §3 "atenção" |
| P5 | Vidro: fundo sólido declarado **antes** do `backdrop-filter`; `@supports not (backdrop-filter)` + `prefers-reduced-transparency` + `prefers-contrast: more` + `data-perf="low"` → superfície `var(--surface)` opaca | SKILL.md §Fallbacks; handoff 02 §3.1 |
| P6 | `prefers-reduced-motion` zera tilt/transforms/animações decorativas; motion ≤300ms operacional / cinematográfico só em landing/auth/onboarding | SKILL.md §Motion; FONTE-DE-VERDADE §7 |
| P7 | Prova visual obrigatória **nos dois temas**: screenshots light E dark (desktop + 390px mobile) antes/depois — evidência E1–E11 do plano v3.2 | handoff 02 §4/§6; plano `AURORA-GLASS-V3.2-PLANO.md` §9 |
| P8 | axe-core sem violações de contraste nos fluxos tocados; foco visível e teclado preservados | PROTOCOLO_QUALIDADE_E_ACEITE; WCAG 2.2 AA |
| P9 | Paridade funcional: nenhuma feature ganha/ perde comportamento entre temas; `dark:` pairs não podem deixar texto claro sobre fundo claro (nem vice-versa) | diagnóstico §1.3 |
| P10 | Parecer independente do Agente 09 (Silas) antes de qualquer integração — NO-GO vigente | handoffs Aurora §8/§12; PROTOCOLO §4 |

**Critério de pronto do slot (este documento):** decisões e mapas
entregues com evidências arquivo:linha/SHA; zero alteração de código;
hipóteses e NÃO VERIFICADO explicitados; handoff emitido.
