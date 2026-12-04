# HANDOFF — Preservação Aurora Glass v3 + Plano v3.2 (NO-GO)

**De**: Devin (Squad 30 — Produto/UX/Design)
**Para**: Agente 00 (Astra) / Agente 09 (Silas) / Agente 08 (docs)
**Data**: 2026-11-27
**Tipo**: preservação + planejamento — **nenhuma implementação nova em `src/`**

## 1. Estado congelado

- Worktree: `D:\Github\Birthub-360` (principal) — envolvida na operação
  global de preservação. **NÃO continuar modificando `src/` aqui** até
  isolamento operacional confirmado (ver §5).
- Branch: `feat/squad-100-criacao-20261125` · HEAD: `8b4d92729e`
- Snapshot integral pré-existente: `d3ccc717fc` (2026-11-26)
- **Todo o trabalho Aurora Glass é POSTERIOR ao snapshot e está
  NÃO-COMMITADO no working tree.** Risco: `git clean`/checkout o apaga.

## 2. Artefatos de preservação criados

- `.agents/handoffs/aurora-glass/v3-worktree.patch` — diff completo
  (tracked + untracked via `--no-index`) de todos os arquivos Aurora.
  Aplicável com `git apply` numa worktree limpa.
- Hashes `git hash-object` dos arquivos validados — ver §4.

## 3. Inventário das alterações (pós-d3ccc717)

**Novos (untracked)**:
- `src/styles/aurora-glass.css` — camada v3.0+v3.1 completa
- `src/components/icons/Icon3D.tsx` — componente ícone 3D (CSS puro)
- `docs/design/AURORA-GLASS-V3.md` — proposta/inventário v3
- `docs/design/AURORA-GLASS-V3.2-PLANO.md` — plano v3.2 (este handoff)

**Modificados (tracked)**:
- `src/main.tsx` — import `aurora-glass.css`
- `src/components/icons/index.ts` — export Icon3D
- `src/components/layout/`: `AppTopbar`, `MainLayout`, `ModuleNavPanel`,
  `ModuleRail` — vidro + Icon3D + canvas aurora
- `src/components/ui/`: `Badge`, `BottomSheet`, `Button`, `Dialog`,
  `Drawer`, `DropdownMenu`, `EmptyState`, `Input`, `PageTitleCard`,
  `Skeleton`, `Table` — classes aurora-*

**NÃO é do Aurora Glass** (não tocar, trabalho de outros agentes):
- `src/components/ui/v2/`, `src/components/layout/v2/`,
  `src/components/states/v2/`, `src/styles/design-v2.css`,
  `motion-v2.css`, `tests/unit/components/ui/v2.a11y.test.tsx` —
  untracked, ownership Agente 33/outros.
- Modificações pré-existentes em `src/features/**`, `tests/**`,
  `.agents/**`, `AGENTS.md`, `docs/orchestration/**` — fora do escopo.

## 4. Hashes dos arquivos (git hash-object, 12 primeiros chars)

```
src/styles/aurora-glass.css            d9be7e3b8cd7
src/components/icons/Icon3D.tsx        a43f5dfe10f1
src/components/icons/index.ts          c445ec322435
src/components/layout/AppTopbar.tsx    94a0d3196989
src/components/layout/MainLayout.tsx   e160f79ee7c8
src/components/layout/ModuleNavPanel.tsx 74d5cdace89a
src/components/layout/ModuleRail.tsx   14d03c6cf94b
src/components/ui/Badge.tsx            113b3d7ebd1a
src/components/ui/BottomSheet.tsx      11bfa9bb5560
src/components/ui/Button.tsx           594de20a7712
src/components/ui/Dialog.tsx           5a72d8ced95d
src/components/ui/Drawer.tsx           b164e50242dd
src/components/ui/DropdownMenu.tsx     a223553a6139
src/components/ui/EmptyState.tsx       d18310410d08
src/components/ui/Input.tsx            ec63bb345e7c
src/components/ui/PageTitleCard.tsx    f4054242e496
src/components/ui/Skeleton.tsx         13d3d9f0b962
src/components/ui/Table.tsx            13b0d32d1f5b
src/main.tsx                           cdf396bc4933
docs/design/AURORA-GLASS-V3.md         46cfc45b6351
```

## 5. Isolamento proposto (O1 do plano v3.2)

1. Agente 00 confirma freeze da worktree principal OU autoriza worktree
   dedicada `D:\Github\Birthub-360-worktrees\squads\squad-30\wt-aurora-v32`
   a partir de `feat/squad-100-criacao-20261125`.
2. `git apply .agents/handoffs/aurora-glass/v3-worktree.patch` na worktree
   nova → v3 preservada, main intocada.
3. Demais alterações não-Aurora do working tree ficam na principal
   (pertencem a outras frentes — não mover).

## 6. Evidências existentes (reuso)

- `npm run typecheck` → PASS (exit 0) — rodado após v3.0+Icon3D+shell,
  **antes** das edições v3.1 de Dialog/Drawer/BottomSheet/DropdownMenu/
  Skeleton e do bloco CSS v3.1. Typecheck não cobre CSS; as edições
  v3.1 foram só strings de className + CSS + doc → risco de tipo nulo,
  mas build de confirmação fica para a worktree isolada.
- `biome lint` → limpo em todos os arquivos tocados (v3.0 e v3.1).
- `npm run build` + `verify:pwa-precache` → PASS (295 entradas) —
  **anterior às edições v3.1**; não vale como validação da v3.1.
- Pendente (matriz E1–E11 em `AURORA-GLASS-V3.2-PLANO.md` §9):
  screenshots light/dark/mobile, axe-core, teclado, focus-visible,
  reduced-motion, Android/Capacitor, regressão visual.

## 7. Investigações vinculadas (do pedido v3.2)

1. **Erro `classList null`**: não investigado nesta sessão — entrar no
   plano como P1 de diagnóstico (provável ref em nó desmontado/portal).
2. **Bloqueadores de autenticação**: sem credencial demo confirmada —
   pré-requisito de toda evidência visual autenticada. Escalar ao
   Agente 00/96 para seed de QA.
3. **Cobertura CI da identidade visual**: inexistente — propor
   `verify:design-tokens` (hex fora da paleta + contraste) → handoff
   Agente 94/99.

## 8. Status e NO-GO

- **NO-GO mantido**: redesign NÃO homologado. Faltam evidências E1–E11
  e parecer independente (Agente 09).
- Sem merge, push, deploy ou exclusões realizados.
- Aguardando: confirmação de isolamento (Agente 00) para iniciar O2+.

## 9. Consolidação global — registro de encerramento (2026-11-27)

- **Separação obrigatória**: `D:\PRESERVACAO\AURORA-GLASS-V3` e
  `D:\PRESERVACAO\V2-OUTRA-FRENTE` permanecem SEPARADOS até reconciliação
  formal de componentes, tokens, estilos, estados operacionais e
  contratos de acessibilidade.
- **Escopo da futura consolidação visual** (uma única identidade e um
  único Design System — sem implementações concorrentes):
  Paleta Neon oficial · Neon Editorial Cinematic · Neon Translucent ·
  Aurora Glass v3.1 + plano v3.2 · Icon3D · Componentes V2 · Lotes 01
  e 02 do Design System · Tela piloto CentralModulesHome · correções
  de acessibilidade do candidato `c05b219bee` · feature flags opt-in da
  `integracao/onda-8`.
- **Responsabilidade transferida** à coordenação global (Agente 00):
  autorização da recuperação isolada, validação de hashes,
  reconciliação técnica e posterior implementação da v3.2.
- **Ressalva formal**: nenhum build anterior homologa a v3.1 completa
  nem a futura v3.2 — gates devem rodar na worktree isolada.
- **NO-GO global mantido.**
