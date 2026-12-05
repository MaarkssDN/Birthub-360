# AU-O02-S03 · Grafo de Dependências e Prioridades de Migração — Componentes e Estados

- **Slot:** AU-O02-S03 (32 — Ema) · Missão AURORA UNITY · AU-O02 · MODO LEITURA
- **Base:** `onda-037-catalogo-21-c1` @ `4a0c45071a92fa4abe3e960ae00a64c83369c59a`
- **Data:** 2026-12-04 · Complementa `S03-inventario-estados.md`
- **Aviso:** este grafo é **hipótese de arquitetura para decisão futura** (Fases AU-O08+), não plano de execução autorizado. Nenhuma migração pode iniciar antes do GATE A1 e da atribuição de ownership.

## 1. Grafo de dependências (fato + inferência marcada)

```
REGRA DE PRODUTO (PRODUCT.md:22 · DESIGN.md:55-58)
        │
        ▼
┌─────────────────────────────────────────────────────────────┐
│ CAMADA CANÔNICA (ownership 33-Célia / Agente 03)              │
│  src/components/ui/                                          │
│   EmptyState ──► OperationalStateContainer ──► Skeleton      │
│   (ui/)         (orquestra 5 estados)      (loading)         │
│        │               │                                     │
│        │               ├── error inline (sem primitivo       │
│        │               │    próprio de ErrorState)           │
│        │               └── stale banner + children           │
│   BlockedState (estado extra, 5º)   VisualState (badges)      │
│   ErrorBoundary (ui/) — ÓRFÃO de consumidores                 │
│   ModulePlaceholder — ÓRFÃO (0 consumidores)                  │
│   index.ts (barrel) — ÓRFÃO (0 imports via barrel)            │
└─────────────────────────────────────────────────────────────┘
        ▲ imports path-direto (~176 arquivos)
        │
┌───────┴─────────────────────────────────────────────────────┐
│ CONSUMIDORES                                                 │
│  features/* (59 módulos) — adoção desigual:                  │
│   alta: commercial-intelligence, cadence, contacts/companies │
│   média: market-intelligence, mesa-tratamento, copiloto-ia,  │
│          playbook, roleplay, crm360                          │
│   baixa/nula: stale-state em qualquer módulo (0 confirmado)  │
│  layout/* (Agente 02): OfflineBanner, SyncIndicator,         │
│          useOnlineStatus — infra de conectividade            │
│  App.tsx: ErrorBoundary RAIZ (components/ErrorBoundary.tsx)  │
└─────────────────────────────────────────────────────────────┘

SISTEMAS CONCORRENTES / PARALELOS (não-canônicos):
 A) src/components/feedback/EmptyState.tsx — ÓRFÃO TOTAL (0 imports),
    API idêntica, visual divergente (hardcoded slate/indigo).
 B) src/components/ErrorBoundary.tsx (raiz) — USADO por App.tsx;
    versão "tela cheia + clientLogger".
 C) src/features/voice-hub/** — DS próprio completo
    (design-system/index.tsx: Button..ToastContainer,
     Skeleton:463, EmptyState:477, Spinner:539)
    + ErrorBoundary duplicado 2× (components/ e design-system/).
    Owner: Agente 12.
 D) Loading ad-hoc: 134 arquivos features/** com animate-spin inline;
    63 arquivos com texto "Carregando".
```

### Arestas de dependência internas relevantes (fato)

- `OperationalStateContainer` importa `EmptyState` (ui), `Skeleton` (ui), `Button` (ui), `cn` (`lib/utils`). → mudar `ui/EmptyState` afeta o container; mudar o container afeta seus 4 consumidores.
- `BlockedState` importa `cn`, framer-motion, lucide — standalone.
- `VisualState` standalone (só `cn`).
- `ui/ErrorBoundary` standalone, **sem consumidores** → remoção/realocação de baixo risco (NÃO VERIFICADO: scripts/e2e fora de `src/`).
- `feedback/EmptyState` standalone, **sem consumidores** → remoção de risco mínimo.
- `ModulePlaceholder` standalone, **sem consumidores** → candidato a remoção ou reuso.

## 2. Prioridades de migração propostas (para AU-O08-S01/S02 e correlatos)

> Ordenação por: risco × valor × dependências × ownership. Nada aqui autoriza execução.

| # | Ação proposta | Dono proposto | Prioridade | Justificativa | Risco |
|---|---|---|---|---|---|
| M1 | **Decidir destino de `src/components/feedback/`** (fundir em `ui/EmptyState` ou remover) — resolver ownership primeiro | 00 + 33-Célia | **P0** (desbloqueia escopo) | Órfão divergente; hoje é dívida silenciosa e armadilha para novos consumidores | Baixo (0 imports) |
| M2 | **Consolidar ErrorBoundary**: eleger canônico, deprecar `ui/` órfão ou raiz conforme decisão; alinhar voice-hub via handoff ao Agente 12 | 33-Célia (ui) + 12 (voice-hub) + 00 | P1 | 4 implementações; a global (raiz) é a efetiva | Médio — App.tsx depende da raiz |
| M3 | **Instrumentar adoção de `state='stale'`**: mapear quais features têm dados cacheáveis (offlineSync.service, IndexedDB do Agente 85/Bóris) e conectar `OperationalStateContainer`/`useOnlineStatus` | 32-Ema propõe; execução por dono do módulo | **P1** | Requisito PRODUCT.md:22 possivelmente não atendido (0 usos confirmados) | Médio — exige dados reais de cache por módulo |
| M4 | **Padronizar loading**: migrar `animate-spin` inline → `Skeleton`/variantes conforme layout; voz-hub fica para o dono | por módulo + 33-Célia (primitivos) | P2 | 134 arquivos; migração incremental por módulo, nunca big-bang | Baixo por arquivo; alto em volume |
| M5 | **Barrel `ui/index.ts`**: ou adotar imports via barrel ou remover re-exports mortos e completar cobertura (`BlockedState`, `ErrorBoundary`, `ModulePlaceholder` ausentes) | 33-Célia | P3 | Higiene; sem impacto funcional hoje | Baixo |
| M6 | **`ModulePlaceholder`**: remover ou redefinir papel (hoje "módulo em desenvolvimento" conflita com "Zero Mock em Produção"?) | 33-Célia + 00 | P3 | 0 consumidores; texto fixo pode violar regra de produto se reusado | Baixo |
| M7 | **Voice Hub DS paralelo**: plano de convergência `design-system/*` → `ui/*` (EmptyState, Skeleton, Spinner, Input, Modal…) | Agente 12 (dono) + 33-Célia | P2 | Maior massa de duplicação (~20 primitivos); alto custo, fazer por fatias | Alto — módulo crítico, app Android |
| M8 | **Cobertura de erro de dados**: avaliar primitivo `ErrorState` dedicado (hoje error vive embutido no container) se houver demanda real | 33-Célia | P3 (YAGNI até evidência) | P2 simplicity; só se M3/M4 mostrarem dor | Baixo |

## 3. Dependências entre itens do checklist de 100 (fato, da matriz AU-O01-S04)

- Itens **63–66** (4 estados) → AU-O08-S01 (Empty/Error), AU-O08-S02 (Loading/Stale): **dependem de M1–M3** para serem implementáveis sem criar mais uma variante.
- Itens **57–58** (Input/CyberInput; Modal/Dialog/Drawer) → AU-O08-S03/S04: mesma lógica de deduplicação; o DS do voice-hub adiciona `Modal`, `Input`, `Select`, `Table`, `Tabs`, `Toast` à fila de concorrentes.
- Itens **59–62, 70** (Card/KPI/Table/Button/IconButton) → AU-O09: `ui/` já tem `Card`, `KpiCard`, `Table`, `Button`, `IconButton`, `AuroraButton` — voice-hub duplica `Card/Button/Table/Modal`.
- Itens **89–98** (a11y/motion) → AU-O12: `BlockedState`/`EmptyState` já têm `role="status"`; `VisualState` tem `aria-label`; padrões a preservar na migração.

## 4. O que NÃO fazer (guardas para fases futuras)

1. Não mover `feedback/EmptyState` para `ui/` sem decisão de ownership (pasta sem dono declarado).
2. Não unificar ErrorBoundary sem mapear consumidores fora de `src/` (e2e, scripts, Capacitor bridge) — NÃO VERIFICADO neste slot.
3. Não exigir `state='stale'` em módulos sem camada de cache real — seria estado falso (viola "nunca dado desatualizado apresentado como atual **sem indicação**" — a inversa também é vedada: indicar stale sem ter stale real).
4. Não tocar `src/features/voice-hub/**` a partir de slots de `ui/` — handoff formal ao Agente 12.
5. Preservar `role="status"`/`aria-live`/`aria-hidden` existentes ao consolidar (checklist a11y embutido nos componentes — ver comentários em `BlockedState.tsx:41-43` e `ui/EmptyState.tsx:24-25`).

## 5. Lacunas para o orquestrador (handoff ao 00)

- **L-1:** declarar dono de `src/components/feedback/` na MATRIZ_PROPRIEDADE (sugestão: 33-Célia, por ser primitivo de UI).
- **L-2:** confirmar se barrel `ui/index.ts` tem consumidores externos (mobile/scripts) antes de qualquer limpeza.
- **L-3:** auditar `Alert.tsx`, `Toaster.tsx`, `Badge.tsx` e `CyberInput/Input` quanto a sobreposição de "error inline" — fora do escopo estados-de-dados deste slot.
- **L-4:** reconciliar com S04/S05/S06 de AU-O02 (outros slots LEITURA em execução — incidente de despacho duplicado registrado no lock) antes de consolidar a Fase 0.1.
