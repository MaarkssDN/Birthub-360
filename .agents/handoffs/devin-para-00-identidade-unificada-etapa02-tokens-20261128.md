# Handoff — Identidade Unificada · Etapa 02 (tokens L3/L4)

**Data**: 2026-11-28 · **Autor**: Devin (coordenação) · **Status**: implementado, aguardando gates na nuvem

## Contexto

Continuação da operação Identidade Unificada (ver `docs/design/identidade-unificada/` e `HISTORICO-CONTINUIDADE.md` no Drive). Decisões D-01–D-08 aprovadas; usuário autorizou implementação direta em `wt-01` e gates pesados na nuvem.

## Ambiente de trabalho

- Worktree: `D:\Github\Birthub-360-worktrees\identidade-unificada\wt-01`
- Branch: `integracao/identidade-unificada` @ `8b4d92729eee4c063b37953681cf55c4d8fffa7c`
- Patch Aurora v3.1 aplicado e verificado por hash (21/21 arquivos vs `handoff-preservacao.md` §4)
- **Sem `node_modules`** — nenhum gate de build/typecheck executável localmente

## O que foi implementado (Etapa 02 — parcial)

Arquivo: `src/styles/aurora-glass.css` — nova seção final "AURORA GLASS v3.2 — Tokens semânticos L3/L4" (+208 linhas):

1. **L3 — Tipografia semântica**: `--type-display|heading|subtitle|body|kpi|meta|link|active|code` (somente cores via `var()`; família/tamanho nas utilities).
2. **Utilities `.type-*`**: 9 classes com família + cor + métrica (Sora/Inter/IBM Plex Mono via `--font-heading|interface|mono`).
3. **L4 — Escala Neon translúcido**: `--neon-{cyan,pink,gold,iris}-{100,200,300,400}` — 100 = cor canônica pura (só fills/bordas), 200–400 = derivações `color-mix` para hierarquia de texto.
4. **`--focus-halo`** + declaração de breakpoints (`--bp-*`), densidade e z-index (`--z-*`) como fonte única.
5. **Fallbacks**: `@supports not (backdrop-filter)` → superfície sólida; `html[data-perf="low"]` → sem blur/transforms 3D (hook para heurística JS futura).

Arquivos novos:
- `scripts/verify-design-tokens.mjs` — gate ratchet de hex literais fora de `src/styles`
- `scripts/ci/design-tokens-baseline.json` — baseline: 178 arquivos / 3.191 hex legados congelados
- `package.json`: script `verify:design-tokens`

Verificado localmente: `node --check` OK, `--write-baseline` executado, verify PASS (0 divergências novas).

## Pendente — gates na nuvem (NÃO executados)

`npm install` · `npx tsc --noEmit` · `npm run lint` · `npm run build` · regressão visual. Nenhum commit/push realizado — aguardando autorização pós-gate.

## Adendo 2026-11-28 — auditorias executadas

**WCAG 2.2 AA dos `--type-*`**: 18/18 pares PASS (dark+light × 3 backgrounds). Menor margem 5.27:1 (link light). Ressalva: validar sobre vidro translúcido na tela piloto.

**Hash V2 (D-04)**: os 21 arquivos-fonte preservados são **semanticamente idênticos** aos de `integracao/onda-8` (`564844ee44`) e ao snapshot `d3ccc717fc` — divergências de hash bruto = CRLF + Biome format. onda-8 tem 2 arquivos V2 extras não preservados: `src/components/kpi/v2/` (KpiCardV2, Agente 38). **V2 não existe na base `8b4d92729e`** — migração exigirá traze-los de onda-8 ou reescrever sobre tokens L3/L4.

## Adendo 2 — Port seletivo V2 (2026-11-28)

Merge de `integracao/onda-8` **descartado** (divergência ~1.175 commits, merge-base `95db5dbd59`). Em vez disso, 27 arquivos portados de `564844ee44` para wt-01 (já em formato Biome):

- `src/components/{ui,states,charts,onboarding,kpi,layout}/v2/` — 19 arquivos
- `src/features/landing/v2/Landing360V2.tsx`
- `src/lib/motion-v2.ts` + `src/styles/{design,motion}-v2.css` (**não importados** — reconciliação pendente)
- `src/components/motion/Reveal.tsx` (dep de Landing360V2)
- `src/config/feature-flags.ts` — versão endurecida D-03 (opt-in, SSR-safe)
- `tests/unit/components/ui/v2.a11y.test.tsx`

Lacunas: `@radix-ui/react-dialog` ausente do package.json (pré-existente); framer-motion ^13.1.1 (nosso) vs ^14.14.0 (onda-8).

## Próximos passos

1. Rodar gates na nuvem/CI sobre `integracao/identidade-unificada`.
2. Etapa 02 restante: auditoria WCAG 2.2 AA dos pares `--type-*`/background (contraste), revisão de `design-v2.css`/`motion-v2.css` como fontes concorrentes.
3. Etapa 03: comparação hash V2 (D-04) e consolidação de componentes.

## Regras ativas

Paleta Neon imutável (C02) · Icon3D em CSS puro · vidro por níveis · NO-GO até homologação · sem merge/push/deploy sem autorização · `prefers-reduced-motion` obrigatório.
