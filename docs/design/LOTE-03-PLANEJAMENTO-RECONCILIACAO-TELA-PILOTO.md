# Planejamento & Reconciliação Visual — Lote 03: Tela Piloto CentralModulesHome (/app/home)
**Data:** 2026-11-27  
**Autor:** Squad 30 (Design, UX, UI) com revisão independente do Agente 09 (Silas) e Coordenação Global (Agentes 00 e 100)  
**Branch de Referência:** `agente/33-componentes-base` (SHA `64c0a174778a2dfe717e42f24e0a18aecbb983bf` preservado)  
**Status:** PLANEJAMENTO APROVADO PARA RECONCILIAÇÃO — IMPLEMENTAÇÃO EM NO-GO  

---

## 1. Auditoria Forense dos 18 Arquivos do Lote 02
Conforme diretriz estrita, realizamos a checagem cruzada dos 18 arquivos do commit `64c0a17477` contra a branch `main` e a branch `integracao/onda-8`:

| Arquivo | Status em relação à `main` | Status em relação a `integracao/onda-8` |
|---|---|---|
| `.agents/reviews/09-parecer-lote-02-componentes-base.md` | **NOVO (Exclusivo desta operação)** | Ausente |
| `scripts/verify-components-base.cjs` | **NOVO (Exclusivo desta operação)** | Ausente |
| `tests/unit/design-system/components-base.test.ts` | **NOVO (Exclusivo desta operação)** | Ausente |
| `src/components/ui/v2/Button.tsx` | Já presente via PR #541 (Idêntico) | Modificado com refinamentos |
| `src/components/ui/v2/Card.tsx` | Já presente via PR #541 (Idêntico) | Modificado com refinamentos |
| `src/components/ui/v2/Input.tsx` | Já presente via PR #541 (Idêntico) | Modificado com refinamentos |
| `src/components/ui/v2/Badge.tsx` | Já presente via PR #541 (Idêntico) | Modificado com refinamentos |
| `src/components/ui/v2/Dialog.tsx` | Já presente via PR #541 (Idêntico) | Modificado com refinamentos |
| `src/components/ui/v2/index.ts` | Já presente via PR #541 (Idêntico) | Modificado com refinamentos |
| `src/components/states/v2/EmptyStateV2.tsx` | Já presente via PR #541 (Idêntico) | Modificado com refinamentos |
| `src/components/states/v2/ErrorStateV2.tsx` | Já presente via PR #541 (Idêntico) | Modificado com refinamentos |
| `src/components/states/v2/LoadingStateV2.tsx` | Já presente via PR #541 (Idêntico) | Modificado com refinamentos |
| `src/components/states/v2/StaleDataIndicatorV2.tsx` | Já presente via PR #541 (Idêntico) | Modificado com refinamentos |
| `src/components/states/v2/index.ts` | Já presente via PR #541 (Idêntico) | Modificado com refinamentos |
| `src/lib/motion-v2.ts` | Já presente via PR #541 (Idêntico) | Modificado com refinamentos |
| `src/styles/design-v2.css` | Já presente via PR #541 (Idêntico) | Modificado com refinamentos |
| `src/styles/motion-v2.css` | Já presente via PR #541 (Idêntico) | Idêntico |
| `tests/unit/components/ui/v2.a11y.test.tsx` | Já presente via PR #541 (Idêntico) | Idêntico |

**Conclusão da Auditoria:**
Os componentes V2 da nossa branch convergiram com a linha principal da `main` (mergeada no PR #541 da Onda 7). Os três artefatos genuinamente novos são a suíte determinística de testes do Lote 02, o harness em Node.js e o parecer formal do auditor independente.

---

## 2. Reconciliação Arquitetural: Design V2 x Aurora Glass v3.1 / v3.2
**Princípio Inegociável:** Zero duplicidade de sistemas concorrentes. Não manteremos `AuroraButton` separado de `Button`, nem `HolographicCard` separado de `Card`. A suíte V2 absorve a estética Aurora Glass e Neon Translucent através de variantes semânticas nativas.

### 2.1 Unificação de Componentes
1. **Button (`src/components/ui/v2/Button.tsx`):**
   - Incorpora a variante `aurora`: gradiente sutil periférico, reflexo translúcido, foco `ring-2` dourado/ciano, sem `!important`, com desaceleração de transição respeitando `prefers-reduced-motion`.
2. **Card (`src/components/ui/v2/Card.tsx`):**
   - Incorpora as variantes `aurora-glass` e `neon-translucent`: fundo `--lux-surface-ground` com `backdrop-blur: 16px`, borda sutil `rgba(0,212,255,0.14)` e gradiente angular difuso nos cantos.
3. **Input (`src/components/ui/v2/Input.tsx`):**
   - Transparência escultural de fundo (`rgba(20,20,26,0.75)`), anel de foco `focus-visible:ring-2` semântico, `aria-invalid` nativo.
4. **OperationalStateContainer (`src/components/ui/OperationalStateContainer.tsx`):**
   - Atua como a casca universal de resiliência visual (Agente 32 — Ema), renderizando os 5 estados (`loading`, `empty`, `error`, `stale`, `ready`) utilizando as superfícies Aurora Glass.

---

## 3. Matriz de Tokens Semânticos & Redução de Fontes Brancas
Para eliminar o ofuscamento visual e conferir sofisticação editorial premium ("Dark Void / Obsidian"):
- **Branco Puro (#FFFFFF) Cego Eliminado do Corpo:**
  - Títulos Display (Sora): Azul Neon (`#00D4FF`), Ouro Suave (`#FFC107` / `#D4AF37`) ou Gradiente Canônico.
  - Subtítulos e Headings Secundários: `#9EADC8` (Slate-400 / contraste 8.58:1 contra `#0D0D0D`).
  - Texto de Leitura / Corpo (Inter): `#CBD5E1` (Slate-300 / contraste 11.2:1 contra `#0D0D0D`) — leitura confortável, suave e sem fadiga visual.
  - Metadados, Badges e KPIs (IBM Plex Mono): Tons semânticos dedicados (`--color-heading-*`).

---

## 4. Protótipos Comparativos da Tela Piloto (`/app/home` — `CentralModulesHome`)

### 4.1 Interface Atual (Legado / Baseline)
- Fundo plano cinza escuro ou preto sólido sem profundidade.
- Cards opacos com bordas cinzas genéricas (`border-slate-800`).
- Textos com predomínio de branco puro `#FFF` desordenado gerando alto brilho.
- Ícones vetoriais monocromáticos 2D estáticos.
- Ausência de tratamento explícito de estados stale/cache no topo da tela.

### 4.2 Interface V2 Inicial (PR #541)
- Introdução de paleta Ouro/Navy e componentes shadcn/ui refatorados.
- Cards mais arredondados (`rounded-xl`), foco acessível por teclado.
- Ícones coloridos por módulo.
- Melhoria de contraste, porém com cards ainda ligeiramente sólidos e sem profundidade atmosférica.

### 4.3 Proposta Visual Unificada (Neon Translucent + Aurora Glass v3.2)
- **Atmosfera Escultural:** Fundo Obsidian canônico `#0D0D0D` com aura difusa suave nos quadrantes de IA e Receita.
- **Bento Grid Editorial:** Módulos `p01` a `p08` com proporções hierárquicas fluidas (Hero Comercial e Hero IA com maior peso visual).
- **Cards Neon Translucent:** Vidro escuro temperado (`rgba(20, 20, 26, 0.65)`), desfoque óptico `backdrop-blur: 16px`, microborda cáustica `1px solid rgba(0, 212, 255, 0.15)`.
- **Ícones 3D / Dimensionalidade:** Elementos de profundidade com iluminação periférica sutil (Layered Glass Icons).
- **Hierarquia de Texto:** Títulos em Sora Cyan/Gold, corpo em Slate-300 calmante e dados em IBM Plex Mono.
- **Barra de Telemetria Operacional:** `<OperationalStateContainer>` no cabeçalho exibindo estado de sincronização em tempo real (online, offline cache, stale com botão de reconexão acessível).
- **Responsividade 320px / 768px / 1440px:** Layout Bento colapsa graciosamente em lista de cartões táteis em dispositivos móveis.

---

## 5. Compatibilidade com Feature Flags (integracao/onda-8)
A ativação da tela piloto seguirá estritamente o mecanismo de opt-in existente em `src/config/feature-flags.ts`:
```typescript
import { isDesignV2Enabled, DESIGN_V2_FLAGS } from '@/config/feature-flags';

// Exemplo no App.tsx ou CentralModulesHome.tsx:
const useV2Experience = isDesignV2Enabled(DESIGN_V2_FLAGS.NEW_COMPONENTS);
```
Se a flag estiver desligada, a tela renderiza o layout estável atual. Zero risco de quebra ou regressão.

---

## 6. Handoffs e Critérios de Aceite para os Squads

### 6.1 Squad 30 (UX, UI e Design) — Agentes 31, 32, 33, 34, 39
- **Agente 33 (Célia):** Refinar as classes e variantes de `design-v2.css` para exportar a variante `aurora-glass`.
- **Agente 31 (Noa):** Adaptar `CentralModulesHome.tsx` para chaveamento condicional via feature flag.
- **Agente 32 (Ema):** Integrar `<OperationalStateContainer>` na raiz de `/app/home`.
- **Agente 34 (Ari):** Validar navegação completa por teclado (Tab, Enter, Space) e taxa de contraste WCAG 2.2 AA.

### 6.2 Squad 00 (Auditoria e Gates) — Agente 09 (Silas) e Agente 03 (Nina)
- Nina (03) executará a suíte de testes funcionais em runtime (Vitest, axe-core).
- Silas (09) emitirá o parecer formal de aprovação da tela piloto vinculado ao SHA específico.

### 6.3 Squad Git / Coordenação Global (Astra 00 / Catarina 100)
- Manutenção do estado **NO-GO** de produção.
- Sem merges na `main` ou deploys até homologação e autorização expressa do Orquestrador Humano.
