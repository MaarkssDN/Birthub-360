---
name: birthhub-dashboard-dataviz
description: Padrões de UX para dashboards, KPIs e visualização de dados do Birth Hub 360° — hierarquia métrica/diagnóstico/tendência/ação, gráficos Recharts honestos e acessíveis, densidade operacional e tokens Aurora. Use ao criar ou revisar dashboards, telas de analytics, cards de KPI, gráficos, tabelas densas ou relatórios.
---

# Dashboard & DataViz — Birth Hub 360°

Contexto: CRM de uso diário e repetido — densidade alta, espaçamento eficiente, decisão em
segundos. Recharts é a lib de gráficos; `recharts` já é chunk manual no Vite. Primitivos:
`src/components/ui/` + `src/components/kpi/` + `charts/v2` (reconciliar com Aurora —
ver `aurora-glass-system`).

## Hierarquia de informação (regra de ouro)

Tudo que precisa ser avaliado "num relance" cabe numa tela — sem scroll para dados críticos,
sem clique para comparar o que deveria estar agrupado. Ordem:

1. **Status** (bom ou não?) → 2. **Tendência** → 3. **Diagnóstico** → 4. **Ação**.

Classifique cada widget antes de posicionar: `métrica | diagnóstico | tendência | ação`.
Drill-down de 1 clique para causas (número → trend → detalhe); nunca 2+ cliques para o básico.

## KPIs e big numbers

- Headline number + delta com **seta + texto + cor** (nunca cor sozinha — WCAG 1.4.1).
- "Last updated" / fonte do dado sempre visível — confiança no dado é feature.
- 3–7 métricas no nível superior; agrupar por pergunta de negócio, não por tipo de gráfico.
- `.aurora-kpi` (hairline de acento no topo) para cards de KPI; `--type-kpi` para o número
  (neon-dourado/ciano dessaturado — nunca neon puro em texto corrido).
- Números alinhados em coluna/tabela: `font-variant-numeric: tabular-nums` obrigatório.

## Seleção de gráfico (pergunta → visual)

| Pergunta | Visual |
|---|---|
| Comparar categorias | Barra (horizontal p/ labels longos) |
| Tendência no tempo | Linha (área só se volume importa) |
| Parte do todo (≤5 fatias) | Donut — >5 fatias = stacked bar ou tabela |
| Distribuição | Histograma/box |
| Correlação | Scatter |
| KPI único | Big number + delta + sparkline |
| Exceção/detecção | Highlight na tabela — não gráfico separado |

## Regras de honestidade (dataviz)

- **Eixo de barra começa em zero** — truncar eixo só com indicação explícita; linha pode ter
  eixo não-zero se marcado.
- **Título do gráfico carrega o takeaway** ("Receita subiu 23% em novembro"), não o nome da
  métrica ("Receita").
- Labels diretos nos dados > legenda; legenda só quando label direto é inviável.
- Eixo com unidade e intervalo; fonte + data de atualização no dashboard.
- Uma pergunta por visualização; split de gráficos densos/multidimensionais.
- Máx ~5–7 séries categóricas por gráfico; além disso top-N + "outros" ou small multiples.

## Cor em gráficos

- Paleta categórica base **Okabe-Ito** (`#000000 #E69F00 #56B4E9 #009E73 #F0E442 #0072B2
  #D55E00 #CC79A7`) ou Paul Tol — testadas para CVD; pode-se "shiftar" levemente para a marca
  mantendo estrutura. Amarelo `#F0E442` é fraco sobre branco — usar `#F5C710` em fills.
- **Teste obrigatório**: desaturar para grayscale — se duas séries se confundem, falhou;
  simular deuteranopia/protanopia.
- Cor sozinha nunca distingue séries: combinar com label direto, tracejado, shape de marcador.
- Sequencial: viridis/cividis (perceptualmente uniformes) — nunca rainbow/jet.
- Contraste dos elementos do chart ≥3:1; labels ≥4.5:1.

## Acessibilidade de charts e tabelas

- Toda visualização tem **alternativa textual**: takeaway em texto + tabela de dados acessível
  (ou CSV) para charts complexos.
- SVGs com `role="img"` + `aria-label` descritivo; valores nunca só em tooltip.
- Tabelas densas: `<th scope>`, `caption`/`aria-label`, `aria-sort` em colunas ordenáveis.
- KPIs que atualizam: `aria-live="polite"` só se a atualização for relevante ao usuário.
- Gráfico nunca usa neon puro como série de dados sem validação AA — cores de dados derivam
  dos tokens semânticos, não da paleta decorativa.

## Densidade e performance

- Densidade alta é o padrão (ferramenta de trabalho), mas: paginação/virtualização em listas
  grandes (`Pagination` compartilhado — nunca render total); skeleton (`Skeleton.tsx` /
  `.aurora-skeleton`) em vez de spinner quando o layout é conhecido.
- Spinner só para waits indeterminados curtos (1–3s); >3s mensurável → progresso determinado
  ou step indicator.
- Empty state (`EmptyState` + Icon3D) ensina o que o módulo faz + CTA — nunca tela em branco.
- Estado de filtro sempre visível; filtros globais agrupados e consistentes entre telas.

## Motion em dashboards

- Nível **Operacional** (≤300ms): transições de filtro, drill-down, update de KPI.
- Chart animations: enter/exit curtas; nada de loop/pulse contínuo em dados de trabalho.
- `prefers-reduced-motion`: cross-fade ~200ms no lugar de slide/zoom.

## Checklist de saída

- [ ] Cada widget classificado (métrica/diagnóstico/tendência/ação) e posicionado por prioridade.
- [ ] KPI com número + delta acessível (seta+texto+cor) + timestamp/fonte.
- [ ] Gráficos seguem a tabela pergunta→visual; eixos honestos; títulos com takeaway.
- [ ] Paleta categórica CVD-safe testada em grayscale; cor+forma redundantes.
- [ ] `tabular-nums` em colunas de números; alternativa textual para cada chart.
- [ ] Estados loading/vazio/erro definidos com Skeleton/EmptyState do DS.
- [ ] Vidro/badge/halo só via taxonomia Aurora (`aurora-glass-system`).
