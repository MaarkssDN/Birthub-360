# Handoff — AU-O02-S05 · Ari (34) → Agente 00 (Astra)

- **De:** 34 — Ari (Acessibilidade WCAG 2.2 AA)
- **Para:** 00 — Astra (orquestração AURORA UNITY)
- **Onda/Missão:** AURORA UNITY · AU-O02 (Fase 0.1 — baseline/inventário)
- **Slot:** AU-O02-S05 — Acessibilidade e motion
- **Status:** concluído (MODO LEITURA — nenhum código/Git alterado)
- **Prioridade:** médio
- **Bloqueador-ref:** nenhum
- **Base:** `onda-037-catalogo-21-c1` @ `4a0c45071a92fa4abe3e960ae00a64c83369c59a`
- **Data:** 2026-12-04

## Entregáveis

- `.agents/runs/aurora-unity/AU-O02/S05-inventario-a11y-motion.md` — inventário completo (axe, teclado, foco, forced-colors, reduced-motion) + tabela de contrastes calculados WCAG.
- `.agents/runs/aurora-unity/AU-O02/S05-plano-testes-a11y.md` — testes contínuos propostos + orçamento de regressões.

## Resumo executivo

A base de a11y do HEAD é **madura**: axe-core E2E em ~34 rotas com gate `critical`/`serious` no CI (`tests/e2e/accessibility.spec.ts`), foco visível global e por token (`--focus-ring` calibrado ≥3:1), `prefers-reduced-motion` cobrindo CSS (`globals.css:1582`) e Framer (`MotionConfig reducedMotion="user"`, `App.tsx:70`), focus trap via Radix Dialog, live regions amplamente presentes.

Contraste calculado (fórmula WCAG, não runtime): neon C02 é **excelente no dark** (5.3–11.9:1) e **reprova como texto no light** (1.5–3.4:1) — o sistema já compensa via `--title-color-*` escurecidos e `--brand-text` (`#007087`, 5.3–5.7:1). Vidro claro/escuro mantém texto ≥11:1 nas aproximações.

## Riscos / achados que exigem decisão

1. **[ATENÇÃO — reconciliar] SkipLink WCAG 2.4.1 ausente neste checkout.** `src/components/a11y/` não existe; `MainLayout.tsx:68` `<main>` sem `id="main-content"`. Handoff anterior (`squad-30/30-para-00-skiplink-wcag241.md`) declara merge em `origin/main`. Ou a branch `onda-037-catalogo-21-c1` divergiu, ou houve remoção — **pedir a Tess/Silas verificação contra origin/main antes de qualquer fase de implementação**.
2. **`forced-colors` e `prefers-reduced-transparency`/`prefers-contrast`: ZERO no HEAD.** Vidros do HEAD (`glass-panel`, `bh-glass`, `vancouver-*`) não têm fallback. O fallback **já existe** em `aurora-glass.css:688` na branch `agente/30-aurora-glass-v32` — garantir que a integração futura o traga junto (senão, regride WCAG 1.4.3/1.4.11 em modo Alto Contraste).
3. **Regra de títulos `globals.css:1882-1990`** força Sora + `--title-color-*` em todos os headings — no dark usa neon cru (passa até como texto normal, ≥5.3:1) mas pode gerar pares inválidos em contextos invertidos; no light já está escurecido. Recomendo inventário de uso real antes de mexer (regra é "superada" documentalmente, mas funcionalmente protege contraste).
4. **Framer `reducedMotion="user"` não colapsa opacity** — fades continuam sob `prefers-reduced-motion` (não é violação WCAG; gera falso positivo de contraste que o spec já mitiga com esperas). Documentado, sem ação.
5. **Cobertura axe ~34 rotas**; estados abertos (dialogs, forms com erro) e temas light/dark não são varridos exaustivamente — plano de expansão no doc de testes.

## Handoffs abertos (para outros donos)

- **Tess (94) / Silas (09):** reconciliar SkipLink HEAD × origin/main (item 1).
- **02-Bento / 08-QA:** harness E2E — confirmar se CI cobre ambos `colorScheme`; viabilidade de emular `forced-colors` no Chromium do CI **[NÃO VERIFICADO]**.
- **01-Ória:** aprovar ratchet de violações axe não-bloqueantes e baseline JSON.
- **02/03 (styles):** teste unitário de contraste de tokens proposto (tabela §3 do inventário) — insumo pronto, execução fora do modo LEITURA.
- **30/31/33:** regra de entrega — telas novas não usam hex neon cru como texto no tema claro; herdar `--title-color-*`/`--subtitle-color-default`.
- **35-Mia:** `useMotionV2()` (branch) já combina flag + reduced motion; handoff dela pedia validação Ari com leitor de tela — fica para fase manual programada.

## Limitações do modo LEITURA

- Nenhum teste executado; contrastes são **cálculos** (fórmula WCAG sobre tokens declarados), não medições de runtime.
- `git log --all` lento (~5 min) — consultas históricas limitadas; branches Aurora Glass inspecionadas via `git show` pontual.
- Evidência ONDA-010 (T02/T07) lida em `D:\PRESERVACAO\...\ONDA-010\` (fora do repo) — relatórios de apoio não copiados.
- axe não cobre: teclado fim-a-fim, leitor de tela real, forced-colors, zoom/reflow, gradientes como texto — todos listados como manuais no plano.

## Não autoaprovação

Este handoff **não** constitui aceite. Aguarda consolidação do 00 e, quando aplicável, parecer do 09-Silas.
