De: Agente 04 — CRM e BI
Para: Agente 03 — Design e Acessibilidade (cc: Agente 00)
Onda: Backlog Onda 5 / DEM-20261116-001
Status: aberto
Prioridade: normal
Bloqueador-ref: MEL-35 (residual)
Sprint destino: backlog-5

## Problema

`CommandPalette.tsx` (propriedade do Agente 03 — `src/components/ui/**`) oferece a ação
`ctx-crm-create` "Nova oportunidade" no grupo "Nesta página" quando a rota ativa é `/app/crm`,
e navega com intent `{type:'open-create'}`. Porém a tela de destino (`src/components/CrmBoard.tsx`,
rota `crm` → "Pipeline CRM") NÃO consome `location.state`/`PaletteIntent` e NÃO possui fluxo real
de criação de lead/oportunidade: os leads entram via prospecção e importação Bitrix, e
`src/features/crm/**` não tem formulário de criação de lead (só `LeadController.createLead` na API,
sem UI).

Resultado: a ação é no-op visual na mesma rota — o usuário clica e nada acontece.

O mesmo no-op pré-existente afeta a quick action global `qa-opportunity` "Nova oportunidade"
(linha ~311), que também navega para `crm` com `open-create` — essa já existia antes do MEL-35,
mas o problema é idêntico e convém decidir os dois casos juntos.

## Arquivo(s) envolvido(s)

- `src/components/ui/CommandPalette.tsx` (linhas ~311 e ~330-334) — dono: Agente 03
- `src/components/CrmBoard.tsx` — consumiria o intent se houvesse fluxo (dono: Agente 04)

## Evidência

- `grep -n "useLocation\|location.state\|PaletteIntent" src/components/CrmBoard.tsx` → sem matches.
- `grep -rln "PaletteIntent\|open-create" src/features/crm src/features/crm360` → sem matches.
- Consumidores existentes do intent `open-create`: `CompanyList`, `ContactList`, `ActivityList`
  (todos em `src/features/**`, propriedade do Agente 04) — `CrmBoard` não é um deles.
- `src/features/crm/components/` contém apenas `BitrixImportModal`, `Kanban*`, `LeadActionBar`,
  `LeadDetailDrawer`, `SavedViewsPanel` — nenhum formulário de criação.

## Alteração necessária (decisão do Agente 03/00)

Duas opções, em ordem de preferência:

1. **Remover/repontar as ações** `ctx-crm-create` e `qa-opportunity` da palette (ou repontá-las
   para uma rota que tenha fluxo real de criação) até existir um fluxo de "nova oportunidade" na
   UI. É a opção mais simples e honesta — não prometer ação que não existe.
2. **Criar o fluxo mínimo**: se o produto quiser "Nova oportunidade" no board, é preciso um
   formulário/drawer de criação de lead (POST `/api/leads` já existe via `leadRoutes`) — isso é
   trabalho de produto/escopo do Agente 04/02, não só de palette, e deve virar demanda própria.

## Teste esperado

- Se opção 1: `npx playwright test` no spec da command palette (handoff
  `03-para-08-teste-command-palette-contextual.md` deve ser atualizado se `ctx-crm-create`
  for removido — o teste pode asserir a presença da ação).
- Se opção 2: evidência de que selecionar "Nova oportunidade" abre o fluxo de criação e persiste
  o lead (verificação do Agente 22).

## Contexto adicional

Investigação feita no handoff `03-para-04-analytics-contraste-temas.md` (item 3) e confirmada
pelo Agente 04 nesta branch. Enquanto o handoff estiver aberto, a ação permanece no-op —
recomenda-se não bloquear o release por isso (prioridade normal), mas registrar a decisão.
