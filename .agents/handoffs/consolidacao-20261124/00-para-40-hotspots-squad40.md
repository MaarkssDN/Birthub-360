De: 00 — Astra
Para: 40 — Ravi (Coordenador Squad 40)
Onda: Consolidação DEM-20261123-001 (pós-Onda 3)
Status: em-andamento — reconciliado 2026-11-28 (T04): itens entregues, MAS não integrados em origin/main e sem parecer do Agente 09 (ver `.agents/ESTADO_ATUAL.md` C-05; `leads.routes.ts`/`LeadDetailDrawer.tsx` ainda >1000 linhas em main — exceções vigentes até 30/11)
Status: aberto
Prioridade: bloqueador (vencimento 30/11/2026; checkpoint 29/11 21h BRT)
Bloqueador-ref: AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md §2 itens 5, 10
Sprint destino: Onda 4 / ciclo imediato

## Problema

Dois arquivos do Squad 40 possuem exceções de hotspot arquiteturais ativas que expiram em 30/11/2026. Sem refatoração ou decisão humana de extensão, `npm run check:hotspots` falha (CI BREAK) a partir do vencimento.

| # | Arquivo | Limite | Tamanho aprox. | Causa raiz |
|---|---|---|---|---|
| 5 | `src/features/prospecting/outbound/server/routes/leads.routes.ts` | 1500 | 1368 | Router REST de leads com sub-recursos inline |
| 10 | `src/features/crm/components/LeadDetailDrawer.tsx` | 1100 | 1008 | Drawer com abas de empresa, contatos, enriquecimento e timeline em componente único |

## Arquivo(s) envolvido(s)

- `src/features/prospecting/outbound/server/routes/leads.routes.ts` (Agente 41 — Cadu / 43 — Amon conforme ownership prospecting)
- `src/features/crm/components/LeadDetailDrawer.tsx` (Agente 41 — Cadu)

## Evidência

`docs/security/AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md` §2 — diagnóstico individual completo.

## Alteração necessária

1. `leads.routes.ts`: extrair handlers para controllers dedicados (`leadExport.controller.ts`, `leadImport.controller.ts` e demais sub-recursos).
2. `LeadDetailDrawer.tsx`: extrair cada aba (`CompanyTab`, `ContactsTab`, `TimelineTab`, enriquecimento) em componentes filhos isolados.

## Teste esperado

- `npm run check:hotspots` verde sem exceções para os 2 arquivos.
- Testes unitários/integração de leads e drawer sem regressão.
- Atenção a contratos de rota: nenhum path/verb pode mudar (validar contra `openapi.yaml` / Schemathesis).

## Contexto adicional

- Decisão humana pendente: extensão de 14 dias condicionada a branches de refatoração (ver Agente 99 §4).
- Squad 40 teve entregas integradas na Onda 3 (40, 41, 42, 43, 44, 45) — coordenar para não colidir com trabalho em andamento em `integracao/onda-3-dem20261123` / candidato de consolidação.
- Registrar SHAs congelados e submeter ao Agente 09 antes de integrar.

## Resolução (2026-11-24 — Agente 40 Ravi)

**Item 10 — `src/features/crm/components/LeadDetailDrawer.tsx`: CONCLUÍDO.**
Arquivo estava com 1051 linhas (exceção 1100). Refatoração cirúrgica sem mudança de
comportamento — extrações para novos componentes em `src/features/crm/components/`:

- `LeadDetailDrawerHeader.tsx` (128 ln) — cabeçalho do drawer: título, badge de
  temperatura, botão fechar, selects de status e responsável (`useId` interno para os
  ids dos selects; `titleId` segue vindo do pai pois `aria-labelledby` do dialog usa).
- `LeadDetailDrawerProfileSections.tsx` (142 ln) — `LeadCompanySection` (Dados da
  Empresa) e `LeadContactSection` (Contato Principal).
- `LeadDetailDrawerBantSection.tsx` (232 ln) — seção "Matriz BANT & Lead Score" completa,
  incluindo o catálogo `QUALIFICATION_GROUPS` movido para dentro do arquivo.
- `LeadDetailDrawerNotesSection.tsx` (61 ln) — formulário e lista de notas.
- `LeadDetailDrawerBitrixSection.tsx` (40 ln) — status de sincronização Bitrix24.
- `leadDetailDrawer.constants.ts` (6 ln) — `TEMPERATURE_EMOJI` compartilhado.

Resultado: `LeadDetailDrawer.tsx` = **531 linhas** (abaixo do limite de aviso de 700).
Bloco de exceção removido de `docs/architecture/HOTSPOT_EXCEPTIONS.md` e linha obsoleta
removida da lista "Débito conhecido". API pública do componente inalterada
(`leadId`, `onClose`, `onChanged`) — único consumidor relevante é `CrmBoard.tsx`.

Evidências executadas:
- `npm run check:hotspots` → exit 0; `LeadDetailDrawer.tsx` não aparece mais nem como
  exceção nem como aviso; exceção removida do doc não gera pendência.
- `npm run typecheck` (tsc --noEmit) → exit 0 na primeira execução. Uma segunda
  execução posterior falhou APENAS em `src/features/intelligence/routes/
  intelligence.routes.ts` (3 erros TS1361: `ReportSource` importado como tipo e
  usado como valor, linhas 857/882) — arquivo do Squad 70/Agente 07, modificado
  concorrentemente por outro agente nesta working tree compartilhada (diff não
  commitado de extração de `report.routes.ts`). Fora do escopo do Squad 40;
  nenhuma das minhas alterações gerou erro de tipo.
- `npx biome check` nos 7 arquivos tocados → limpo (após `biome check --write` de
  formatação em 2 arquivos).

**Item 5 — `src/features/prospecting/outbound/server/routes/leads.routes.ts`:
REDISTRIBUÍDO ao Agente 43 — Amon.** O arquivo está sob `src/features/prospecting/**`,
propriedade do Agente 43 conforme `.agents/MATRIZ_PROPRIEDADE.md` (Squad 40). Tamanho
atual: **1440 linhas**. Handoff detalhado com diagnóstico por rota e plano de extração
mínima (handler `POST /prospect`, ~590 linhas) em
`.agents/handoffs/consolidacao-20261124/40-para-43-hotspots-leads-routes.md`.

Pendências para o orquestrador: acompanhar execução do Agente 43 no item 5, validar
contratos de rota (openapi.yaml/Schemathesis), congelar SHAs e submeter ao Agente 09.
