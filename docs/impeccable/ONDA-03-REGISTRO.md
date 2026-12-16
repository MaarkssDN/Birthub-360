# Onda 03 — distill, clarify, adapt, animate, delight

Data: 2026-12-12 · Base: `f05b32c7`.

| Comando | Arquivo | Mudança | Por quê |
|---|---|---|---|
| distill | `CrmBoardToolbar.tsx` (`CrmBoardVitals`) | saiu o chip fixo "Diagnóstico: Pipeline Saudável" com ponto pulsando | texto constante, não derivado de `pipelineMetrics`; afirmava saúde que ninguém mediu (AGENTS.md §25) |
| distill | `CrmBoardToolbar.tsx` (cabeçalho) | saiu o rótulo "PIPELINE COMERCIAL REVENUE OS" com ponto pulsando | eyebrow decorativo; o título já diz a etapa |
| distill | `SinglePageDashboard.tsx` | saíram as pílulas "Command Center 360°" (radar girando) e "SISTEMA OPERACIONAL" (ponto pulsando); saiu o selo "Ativo" do card de pipeline | status sem fonte de dado; o selo aparecia até com valor `—` |
| clarify | `RealtimeCockpitWidget.tsx` | "SSE Live" → "Ao vivo"; "Polling Ativo" → "Atualização periódica" | jargão técnico na frente do vendedor |
| clarify | `CrmBoard.tsx` | dica do funil reescrita sem emoji; não fala mais em "passe o cursor" | o tempo parado e as tecnologias já aparecem no card, sem hover (inclusive no celular) |
| adapt | `CrmBoardToolbar.tsx` (filtros) | cada filtro ocupa a linha inteira no celular, select com `min-w-0 flex-1`; a partir de `sm` volta ao tamanho natural (máx. 16rem) | select de dono vazava a tela |
| animate | `ContextualTip.tsx` | ícone sem `animate-pulse`; fundo sem gradiente âmbar→laranja→azul | movimento e gradiente sem informação |
| animate | `LiveCopilotHUD.tsx` | barras de áudio: `animate-bounce` → `motion-safe:animate-pulse`; microfone sem pulso extra | bounce é proibido pela Impeccable; agora respeita reduced-motion |
| animate | `RealtimeCockpitWidget.tsx` | ponto "ao vivo" com `motion-safe:` | respeitar reduced-motion |
| delight | `KanbanColumn.tsx` | coluna vazia: emoji 📥 + texto mono em caixa alta → ícone `Inbox` + "Nenhum lead nesta etapa. Solte cards aqui para mover." | estado vazio que explica; a frase "Solte cards aqui" foi mantida porque os testes e2e a procuram |

Teste ajustado: `tests/unit/components/CrmBoardToolbar.test.tsx` agora confere que "Pipeline Saudável"
não aparece mais (mudança intencional).

Também nesta leva: `biome format` nos arquivos da Onda 02 (AppTopbar, ModuleNavPanel,
DashboardBuilderModal), que tinham ficado fora do formato.

## Verificação
- `npx tsc --noEmit` → exit 0.
- `npx biome lint` (components, crm, dashboard, copilot) → 0 erros, 31 avisos (mesmos 31 na base).
- `npx biome format` nos 13 arquivos alterados desde a Onda 01 → sem diferenças.
- `vitest` (tests/unit/components, features/crm, features/dashboard, hooks do CRM) → 97 arquivos, 669 testes passando, 1 pulado.
- e2e (`crm-kanban*.spec.ts`) e visual: **NÃO EXECUTADO** (Chromium bloqueado no ambiente).
