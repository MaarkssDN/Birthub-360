# AU-O02 · S05 — Plano de Testes Contínuos e Orçamento de Regressões A11y/Motion

- **Missão:** B360-MISSAO-AURORA-UNITY-001 · slot AU-O02-S05 (34 — Ari)
- **Modo:** LEITURA — este documento é proposta; **nenhuma linha de teste foi criada/alterada**.
- **Base auditada:** `onda-037-catalogo-21-c1` @ `4a0c4507`
- **Data:** 2026-12-04

---

## 1. Estado da arte de testes (ver inventário S05 para evidências)

Já existe e deve ser **preservado**:

| Suíte | Arquivo | Cobertura |
|---|---|---|
| axe-core E2E (gate CI) | `tests/e2e/accessibility.spec.ts` | ~34 rotas; falha só em `critical`/`serious`; anexa JSON completo |
| axe E2E CI | `ci.yml:365`, `playwright-ci.yml:101` | roda `npm run test:e2e` |
| A11y unitária primitivos | `tests/unit/components/ui/v2.a11y.test.tsx`, `Modal.a11y.test.tsx`, `A11yPrimitives.test.ts` | focus trap/Radix, aria-invalid, Escape |
| A11y telas/feature | `CentralModulesHomeViews.a11y.test.tsx`, `PillarToolsForms.a11y.test.tsx`, `ApproachGeneratorCard.a11y.test.tsx`, `labels.a11y.test.tsx` | pontual por feature |
| Theme tokens | `tests/unit/design-system/theme-accessibility.test.ts` | guarda `!important` em index.css (superfície mínima) |
| Kanban teclado | `tests/e2e/crm-kanban.spec.ts` | drag por teclado |
| Visual regression | `tests/e2e/visual.spec.ts` + snapshots | layout, não contraste |

**Lacunas confirmadas:** sem teste de `forced-colors`, sem teste de `prefers-reduced-transparency`, sem skip-link E2E (componente ausente no HEAD), sem medição de contraste de gradiente/texto-clipped, cobertura axe limitada a estado default de cada rota.

## 2. Testes contínuos propostos (ordem de custo/benefício)

### P0 — endurecer o que já existe (barato, sem novas dependências)

1. **Orçamento de regressão axe:** manter gate `critical`/`serious` (não afrouxar — proibido por governança). Adicionar **ratchet de violações não-bloqueantes**: anexar contagem de `moderate`/`minor` por `impact`+`id` ao `axe-results` e falhar se a contagem **subir** vs. baseline commitada (ex.: `tests/e2e/a11y-baseline.json`). Reduz backlog incremental sem travar CI hoje. → requer decisão de Ória/QA (dono de aceite).
2. **Rodar axe também em `light` e `dark`**: hoje o spec não fixa tema — se o app segue `prefers-color-scheme` do SO, o CI pode cobrir só um tema. Proposta: `test.use({ colorScheme: 'dark' })` num bloco e `'light'` noutro para as rotas críticas (login, dashboard, settings) — custo ~2× nessas rotas. → verificar primeiro qual tema o CI efetivamente exercita hoje **[NÃO VERIFICADO]**.
3. **Estados interativos**: estender spec (ou novo spec) para abrir 1 dialog, 1 form com erro e 1 menu por rota-shell — axe no estado aberto pega violações que o estado default não vê.

### P1 — cobrir o que o axe não vê

4. **Teste de skip-link** (quando o componente for reintegrado — depende do handoff de reconciliação): E2E "Tab na primeira tela foca skip link → Enter move foco para `#main-content`". Barato via Playwright `page.keyboard`.
5. **`forced-colors` smoke**: Playwright/Chromium suporta emulação parcial via CDP (`Emulation.setEmulatedMedia` feature `forced-colors`); teste de fumaça em 3 rotas verificando que texto permanece legível (asserção visual ou de computed style — ex.: `forced-color-adjust` não desligado indevidamente). **[NÃO VERIFICADO se a versão do Chromium do CI suporta — validar antes]**. Alternativa: checklist manual documentado por release.
6. **`prefers-reduced-motion` regressão**: unit/E2E assert de que `MotionConfig reducedMotion="user"` está presente (já estrutural) + snapshot de que `document.getAnimations()` não tem `running` sob a preferência em páginas-chave. Já parcialmente coberto pelas esperas do spec — formalizar como teste dedicado.
7. **Contraste de tokens em teste unitário**: estender `theme-accessibility.test.ts` (hoje só checa `!important`) com tabela de pares token×superfície × tema, calculando luminância relativa WCAG em Node — os mesmos cálculos deste inventário (§3) viram regressão automática. Cobre tokens, **não** composições de runtime.

### P2 — manual programado (não automatizável hoje)

8. **Checklist manual por release** (dono: Ari + revisor de onda): NVDA/VoiceOver em login→dashboard→1 fluxo CRM; Windows High Contrast nas telas glass; zoom 200%; gradiente-título amostrado visualmente. Registrar em `.agents/reviews/` como evidência de aceite.
9. **Harness de medição de contraste composto** (padrão já usado no repo para `--critical`/`--info`): script que abre a página, lê `getComputedStyle` de pares texto×fundo reais (incluindo `color-mix` resolvido) e calcula razão — transforma "NÃO VERIFICADO" em evidência. Reaproveita a técnica documentada nos comentários de `globals.css` (linhas ~640-680). Candidato a script em `scripts/a11y/` sob ownership do Agente 02/08 — **handoff necessário**, Ari não é dono de `scripts/`.

## 3. Orçamento de regressões (proposta)

| Métrica | Baseline | Orçamento |
|---|---|---|
| Violações axe `critical`/`serious` | 0 (gate atual) | **0 — inegociável** |
| Violações axe `moderate`+`minor` | contagem atual desconhecida [NÃO VERIFICADO — rodar spec e anexar JSON] | **não aumentar** (ratchet) |
| Rotas cobertas pelo spec | ~34 | aumentar com cada tela nova; meta: 100% das rotas `/app/*` do `moduleRegistry` |
| Pares token×superfície AA (unit) | parcial | 100% dos pares documentados em §3 do inventário |
| `forced-colors`/`reduced-transparency` | 0 no HEAD | ≥1 smoke por release após integração Aurora Glass |
| Tempo do spec axe | atual (34 testes × signUp) | +20% máx. por rodada de expansão; considerar projeto separado no Playwright para não inflar `test:e2e` crítico |

## 4. Dependências e handoffs necessários

- **Para 01-Ória (QA/aceite):** aprovar política de ratchet de violações não-bloqueantes e destino do baseline JSON.
- **Para 08-QA:** dono de `tests/e2e/**` — qualquer alteração no spec deve passar por ele; patches propostos aqui são insumo, não implementação.
- **Para 02/03 (styles/tokens):** se o teste unitário de contraste de tokens for aprovado, vive em `tests/unit/design-system/` (teste, não CSS — ownership de teste, não de `src/styles`).
- **Para 30/31/33:** telas novas DEVEM herdar `--title-color-*`/`--subtitle-color-default` corretos por tema e não usar hex neon cru em texto claro — regra a constar no checklist de entrega de tela.
- **Pendente de reconciliação:** SkipLink ausente no HEAD vs. handoff "mergeado em origin/main" — dono: Tess (Git) + Silas (auditoria). **Bloqueia** o teste P1-4.
- **Pendente:** confirmar se CI cobre ambos os temas (colorScheme) — dono: 05-Luma/02-Bento (harness).

## 5. Critérios de sucesso verificáveis (DoD do slot)

- [x] Inventário completo de axe/teclado/foco/forced-colors/reduced-motion com evidências arquivo:linha — **entregue em `S05-inventario-a11y-motion.md`**
- [x] Tabela de contrastes calculada com fórmula WCAG declarada — **§3 do inventário**
- [x] Plano de testes contínuos com orçamento — **este documento**
- [ ] (fora do modo LEITURA) implementação de qualquer item P0–P2
- [ ] (fora do modo LEITURA) execução de axe/medição em runtime
