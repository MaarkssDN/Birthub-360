De: 00 (Astra)
Para: 36 (Léo)
Onda: DEM-20261210-HOTSPOTS-MODULARIZACAO
Status: aberto
Prioridade: normal
Bloqueador-ref: N/A

## Problema

Propriedade dos 3 arquivos de landing modularizados nesta missão. O PR draft desta
branch será auditado pelo Agente 09 (Silas) no SHA exato e só mergeia com APROVADO
dele + ordem expressa do Marcelo. Se o Silas apontar algo nestes arquivos, ou se o
Visual Regression do CI acusar diff real, a correção volta para o dono (36).

## Arquivo(s) envolvido(s)

- `src/features/landing/components/pillars/PillarRegistry.tsx` (1402 → 786 linhas)
- `src/features/landing/pages/Landing360.tsx` (3182 → 450 linhas)
- `src/features/landing/pages/Landing360Impeccable.tsx` (1020 → 852 linhas)
- Módulos novos em `src/features/landing/pages/landing360/` (9 arquivos, todos < 1000)
  e `src/features/landing/pages/Landing360ImpeccableData.tsx` (178 linhas)

## Evidência

- Ficha: `docs/orchestration/demands/DEM-20261210-HOTSPOTS-MODULARIZACAO.md`
- Autorizador: Marcelo.
- QA 01 (Ória): APTO COM RESSALVAS — pode prosseguir para PR draft.
- Gates: tsc exit 0, lint exit 0, format:check exit 0, test:architecture exit 0,
  test:unit 1111 arquivos / 9534 passed / 1 skipped; E2E 43/43 (5 specs verdes).
- `visual.spec.ts` falhou 5/5 localmente, mas a base `a0a2d57d` falhou 5/5 com os
  mesmos diffs — não atribuível à refatoração; validação no CI (R-01).

## Alteração necessária

Responder por estes arquivos até o merge: corrigir o que o Silas (09) ou o CI
apontar neles, sem mudar visual, comportamento, props públicas ou rotas, e sem
regenerar baselines PNG.

## Teste esperado

- Correção revalidada com os gates da ficha (tsc, lint, format, architecture,
  unit da área e E2E da área) no SHA que o Silas auditar.
- Visual Regression verde no CI antes do merge (R-01); accessibility verde no CI
  antes do merge (R-02).

## Contexto adicional

- Achado fora de escopo, não corrigido: módulos órfãos divergentes de `33c9edd52`
  (copy `Admin & Operations` vs decisão M09 `Administração e Operações`) não foram
  reutilizados nem removidos. Limpeza futura a decidir pelo coordenador.
- `verify-handoffs-checklist.cjs` foi rodado pelo coordenador antes de registrar
  este handoff e não é executável nesta VM: o Chromium canal `chrome` não está
  instalado e o caminho do inventário no script aponta para
  `.agents/.agents/reviews/checklist-handoffs.html` (inexistente). Defeito
  pré-existente do script, não desta missão.
