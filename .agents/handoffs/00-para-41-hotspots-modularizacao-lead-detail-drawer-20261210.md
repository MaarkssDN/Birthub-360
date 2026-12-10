De: 00 (Astra)
Para: 41 (Cadu), sob 40 (Ravi)
Onda: DEM-20261210-HOTSPOTS-MODULARIZACAO
Status: aberto
Prioridade: normal
Bloqueador-ref: N/A

## Problema

Propriedade do `LeadDetailDrawer` modularizado nesta missão. O PR draft desta
branch será auditado pelo Agente 09 (Silas) no SHA exato e só mergeia com APROVADO
dele + ordem expressa do Marcelo. Se o Silas apontar algo neste arquivo, ou se o
CI acusar regressão nos fluxos de leads, a correção volta para o dono (41).

## Arquivo(s) envolvido(s)

- `src/features/crm/components/LeadDetailDrawer.tsx` (1057 → 537 linhas)
- `src/features/crm/components/LeadDetailDrawerHeader.tsx` (1 linha: `text-ink` →
  `text-title-default` no `h2`, correção da extração para restaurar o visual do
  redesign)
- Módulos religados (órfãos pré-existentes de `b80d6b7cd`, nenhum arquivo novo):
  `LeadDetailDrawerProfileSections.tsx`, `LeadDetailDrawerBantSection.tsx`,
  `LeadDetailDrawerNotesSection.tsx`, `LeadDetailDrawerBitrixSection.tsx`,
  `leadDetailDrawer.constants.ts`

## Evidência

- Ficha: `docs/orchestration/demands/DEM-20261210-HOTSPOTS-MODULARIZACAO.md`
- Autorizador: Marcelo.
- QA 01 (Ória): APTO COM RESSALVAS — pode prosseguir para PR draft.
- Gates: tsc exit 0, lint exit 0, format:check exit 0, test:architecture exit 0,
  test:unit 1111 arquivos / 9534 passed / 1 skipped (unit CRM 218/218);
  E2E 43/43 (lead-card-workflow 1/1, leads-crud 3/3).

## Alteração necessária

Responder por estes arquivos até o merge: corrigir o que o Silas (09) ou o CI
apontar neles, sem mudar visual, comportamento, props públicas ou rotas, e sem
regenerar baselines PNG.

## Teste esperado

- Correção revalidada com os gates da ficha (tsc, lint, format, architecture,
  unit da área e E2E da área) no SHA que o Silas auditar.
- E2E de leads e accessibility verdes no CI antes do merge (R-02).

## Contexto adicional

- O `useId` de status/responsável vive agora dentro do Header; o pareamento
  `label htmlFor` ↔ `select id` viaja junto (conferido pelo 34 Ari, tokens a11y
  base vs atual idênticos, 123/123).
- `verify-handoffs-checklist.cjs` foi rodado pelo coordenador antes de registrar
  este handoff e não é executável nesta VM: o Chromium canal `chrome` não está
  instalado e o caminho do inventário no script aponta para
  `.agents/.agents/reviews/checklist-handoffs.html` (inexistente). Defeito
  pré-existente do script, não desta missão.
