De: Sessão Impeccable (Claude, redesenho pedido pelo dono do produto em 12/12/2026)
Para: 05 (Luma), 94 (Tess)
Onda: Impeccable 06
Status: aberto
Prioridade: alto
Bloqueador-ref: N/A
Sprint destino: antes da integração do branch `claude/project-thread-7kxryi`

## Problema
A1 do parecer `.agents/reviews/09-impeccable-redesign-966f6a97.md` (BLOQUEADO): `test:e2e`,
`test:visual` e as screenshots de depois não rodaram, porque o ambiente de nuvem bloqueia o download
do Chromium.

## Arquivo(s) envolvido(s)
- Baselines que devem divergir de propósito: `tests/e2e/visual.spec.ts-snapshots/dashboard-*`,
  `crm-board-*` e `visual-regression/baselines/visual.spec.ts/*` (topbar, rótulos de KPI, selos removidos).

## Evidência
Download bloqueado (`PLAYWRIGHT_DOWNLOAD_HOST=http://127.0.0.1:1`, `/opt/pw-browsers` vazio).

## Alteração necessária
Rodar `npm run test:e2e` e `npm run test:visual` no branch, conferir cada diferença visual contra
`docs/impeccable/ONDA-0*.md`, regerar as baselines aprovadas e anexar screenshots de depois.
Push/CI dependem do sim do dono do produto.

## Teste esperado
e2e verde; diferenças visuais só nas áreas listadas nos registros das ondas.

## Contexto adicional
Depois disso, nova revisão do 09 sobre o commit final.
