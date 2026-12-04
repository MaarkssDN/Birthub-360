# CONSOLIDAÇÃO GLOBAL — IDENTIDADE VISUAL UNIFICADA
## Aurora Glass × Reconciliação Identidade V2.1 × Design System (Lotes 01–03)

**Data**: 2026-11-27 · **Status**: NO-GO GLOBAL — nenhuma implementação ativa
**Origem**: sobreposição identificada pelo usuário entre as três operações.
Este documento TRANSFERE o conhecimento; não é um novo planejamento
independente — consolida o que existe e aponta dependências.

---

## 1. MISSÃO UNIFICADA (declaração do usuário)

As três operações serão unificadas em **uma única missão de identidade
visual**, usando: paleta Neon oficial (imutável), Aurora Glass,
Neon Translucent, Icon3D e **um único Design System** — sem componentes
ou implementações concorrentes.

Escopo registrado da consolidação: Paleta Neon oficial · Neon Editorial
Cinematic · Neon Translucent · Aurora Glass v3.1 + plano v3.2 · Icon3D ·
Componentes V2 · Lotes 01 e 02 do Design System · Tela piloto
CentralModulesHome · correções de acessibilidade do candidato
`c05b219bee` · feature flags opt-in da `integracao/onda-8`.

---

## 2. MAPA DAS TRÊS OPERAÇÕES

### OPERAÇÃO A — AURORA GLASS (Squad 30 · Devin)
- **Estado**: implementada v3.0+v3.1 na worktree principal
  `D:\Github\Birthub-360`, branch `feat/squad-100-criacao-20261125`,
  NÃO-commitada, POSTERIOR ao snapshot `d3ccc717fc`.
- **Commit-base exato**: `8b4d92729eee4c063b37953681cf55c4d8fffa7c`
- **Preservação**: `D:\PRESERVACAO\AURORA-GLASS-V3\`
  - `v3-worktree.patch` (21 arquivos) + `arquivos/` (cópia integral)
  - `handoff-preservacao.md` (inventário + hashes git hash-object)
  - `RESTORE.md` (recuperação: worktree + git apply --check)
  - `MANIFESTO-SHA256.txt` — verificado 100% OK
  - `RELATORIO-ENCERRAMENTO.txt`
- **Docs no repo**: `docs/design/AURORA-GLASS-V3.md`,
  `docs/design/AURORA-GLASS-V3.2-PLANO.md`,
  `.agents/handoffs/devin-para-00-preservacao-aurora-glass-v3-20261127.md`,
  `.agents/handoffs/RELATORIO-ENCERRAMENTO-AURORA-GLASS-20261127.txt`
- **Evidências**: typecheck PASS, biome lint limpo, build+precache PASS
  (PARCIAL — anterior às edições v3.1; ressalva formal registrada).
- **Plano v3.2 aprovado, NÃO iniciado**: tokens `--type-*`, escala
  neon-*, taxonomia 5 superfícies, Icon3D v3.2, fallback @supports,
  reconciliação V2, investigações (classList null, auth, CI design).

### OPERAÇÃO B — RECONCILIAÇÃO DA IDENTIDADE V2.1
- **Código-fonte preservado**: `D:\PRESERVACAO\V2-OUTRA-FRENTE\`
  - 23 arquivos untracked: `src/components/ui/v2/`, `layout/v2/`,
    `states/` (v2), `charts/v2/`, `onboarding/v2/`, `features/landing/v2/`,
    `src/lib/motion-v2.ts`, `src/styles/design-v2.css`,
    `src/styles/motion-v2.css`, `tests/unit/components/ui/v2.a11y.test.tsx`,
    `documentacao-aplicacao/v2/`
  - `MANIFESTO-SHA256.txt` — verificado 100% OK
- **Docs/planejamentos no repo**:
  - `.agents/runs/31-noa-navigation-v2.md` … `38-nara-dashboards-v2.md`
    (Squad 30 v2, 8 runs)
  - `.agents/runs/squad-30-v2-run-a11y-home-cards.md`
  - `.agents/handoffs/devin-para-00-continuidade-v2-consolidacao-no-go-20261120.md`
  - `.agents/handoffs/03-para-00-continuidade-design-tokens-v2-e-modernizacao-telas-20261120.md`
  - `.agents/handoffs/roadmap-v2-onda-{1,3,4,transversais,transversais-2}/`
  - `documentacao-aplicacao/v2/DESIGN-PREMIUM-V2.md` (cópia preservada)
  - `ONDA-DESIGN-PREMIUM-2026-11-24{,-RESULTADO}.md` (em `.agents/handoffs/`)
- **Risco central**: v2 é sistema paralelo (components/ui/v2 duplica
  Card/Button/Dialog/Input/Badge). Regra da consolidação: reconciliar —
  migrar para tokens Aurora ou aposentar — nunca manter dois DS.

### OPERAÇÃO C — DESIGN SYSTEM (Lotes 01–03)
- **Handoff canônico**: `.agents/handoffs/HANDOFF-DESIGN-SYSTEM.md`
  ("Design System Bible" — gerado a partir do código real + screenshots).
- **Ferramental de evidência**: `design-system-guide/` no repo
  - `BIRTH-HUB-360-DESIGN-SYSTEM-GUIDE.html` + `-assets/`
  - `_tools/`: `capture.mjs` (263 screenshots reais × 7 viewports),
    `states.mjs`, `compshots.mjs`, `compindex.mjs` (465 componentes),
    `tokens.mjs` (166 tokens, 233 hex hardcoded, 512 classes Tailwind),
    `icons.mts` (82 brand + 227 lucide + 16 inline), `build.mjs`.
- **Dados já gerados**: `screens/` 263 PNGs, `data/*.json` (medições
  DOM computadas), `components/` 24 recortes, `brand/` logos oficiais.
- **Lotes**: escopo de UI States/Lotes registrado nos runs
  `32-ema-ui-states-v2.md` e handoffs `32-para-30-estados-ui-feedback.md`;
  tela piloto `CentralModulesHome` e correções a11y do candidato
  `c05b219bee` constam no escopo de consolidação do usuário.
- **Tokens canônicos auditados**: `docs/design/TOKEN-AUDIT.md`.

---

## 3. DEPENDÊNCIAS ENTRE AS OPERAÇÕES

```
Design System (tokens canônicos + evidência)
        │ fornece tokens/paleta/fontes
        ▼
Aurora Glass v3.x ──consome──▶ Neon oficial (#00D4FF/#FF2D9B/#FFC107/#8B7DFF)
        │                       Sora/Inter/IBM Plex Mono
        ▼
V2.1 (componentes/estados alternativos)
        │ DEVE migrar para tokens Aurora ou ser aposentado
        ▼
Missão unificada: 1 identidade, 1 DS, telas (CentralModulesHome piloto)
```

- Aurora Glass JÁ usa os tokens canônicos — não recria paleta.
- V2.1 é o maior risco de duplicidade: qualquer merge dela exige
  reconciliação prévia com `ui/` + `aurora-glass.css`.
- Design System é a fonte de verdade para tokens/evidências —
  `tokens.mjs`/`TOKEN-AUDIT.md` devem validar qualquer token novo
  (`--type-*`, `--neon-*`, `--glass-*`).

---

## 4. DECISÕES JÁ TOMADAS (não rediscutir)

1. Paleta Neon oficial é IMUTÁVEL — Aurora é camada de superfície.
2. Ícones 3D em CSS puro (Icon3D) — sem WebGL/Three.js por ícone.
3. Vidro com 3 níveis (subtle/glass/pop) + scrim; nunca vidro-sobre-
   vidro sem separação de nível de blur.
4. Texto: neon "aveludado" para display/headings/KPIs; corpo em
   cinza azulado (--ink-2); v3.2 substitui remap text-white por
   tokens --type-* semânticos.
5. prefers-reduced-motion e fallback @supports backdrop-filter são
   obrigatórios (v3.2 planeja data-perf="low").
6. Sem aparência gamer: proibido glow infinito, scan loops, arco-íris.
7. Nenhum merge/push/deploy sem parecer independente (Agente 09).

---

## 5. PENDÊNCIAS TRANSFERIDAS (checklist da missão unificada)

- [ ] Autorização de isolamento (Agente 00) → worktree exclusiva.
- [ ] Aplicar `v3-worktree.patch` + validar hashes (RESTORE.md).
- [ ] Reconciliar V2.1: inventariar uso real de `ui/v2`, `design-v2.css`,
      `motion-v2.css`, `states/v2`, `charts/v2`, `onboarding/v2`,
      `landing/v2`, `layout/v2` → migrar ou aposentar (handoff 33/outros).
- [ ] Implementar tokens `--type-*` + escala `neon-*` (v3.2 O2).
- [ ] Icon3D v3.2 (translucidez, reflexo, :active, fallback shadow).
- [ ] Cobertura: KPI cards, gráficos/tooltips, filtros, toasts,
      notificações, menus, busca, auth, mobile (v3.2 O4).
- [ ] Investigações: erro `classList null`; bloqueadores de auth;
      gate CI `verify:design-tokens`.
- [ ] Evidências E1–E11 (plano v3.2 §9): light/dark, desktop/tablet/
      mobile, antes/depois, contraste, axe-core, teclado, focus-visible,
      reduced-motion, Android/Capacitor, regressão visual, gates.
- [ ] CentralModulesHome piloto + correções a11y `c05b219bee` +
      flags opt-in `integracao/onda-8`.
- [ ] Atualizar Brandbook, Design System, Design Language, Motion
      System, manual de componentes e iconografia — somente após
      homologação.
- [ ] Testes: suite v2.a11y existente deve ser reconciliada com a
      implementação final (não manter teste de sistema paralelo).

---

## 6. BRANCHES / COMMITS / WORKTREES RELEVANTES

- `feat/squad-100-criacao-20261125` @ `8b4d92729e` — branch de trabalho
  (worktree principal; CONGELADA para src/ até isolamento).
- `d3ccc717fc` — snapshot integral do working tree (2026-11-26).
- `design-system/handoff` — branch do HANDOFF-DESIGN-SYSTEM.
- `integracao/onda-8` — feature flags opt-in (escopo de consolidação).
- Candidato a11y `c05b219bee` — correções a ser integradas.
- Dezenas de worktrees de squads em `D:\Github\Birthub-360-worktrees\`
  — NÃO tocar; consolidação futura decide quais foram mergeadas.

---

## 7. EVIDÊNCIAS EXISTENTES (reuso — não repetir pesado)

- typecheck PASS, lint limpo, build+precache PASS (parcial p/ v3.1).
- 263 screenshots reais + medições DOM (design-system-guide).
- tokens.json: 166 tokens, 233 hex hardcoded catalogados.
- compindex.json: 465 componentes mapeados.
- Manifestos SHA-256 verificados dos dois conjuntos preservados.

---

## 8. TRANSFERÊNCIA DE RESPONSABILIDADE

À coordenação global (Agente 00 — Astra):
1. Autorizar isolamento e worktree exclusiva da missão unificada.
2. Validar hashes e aplicar patch Aurora (RESTORE.md).
3. Reconciliar V2.1 × ui/ × Aurora antes de qualquer merge.
4. Design System (Agente 33) é dono dos tokens/componentes finais.
5. Agente 09 (Silas) emite parecer independente — NO-GO até lá.

**NO-GO GLOBAL MANTIDO. Nenhuma implementação, branch, worktree,
merge, push, deploy ou exclusão foi executada nesta consolidação.**
