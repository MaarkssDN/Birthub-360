# Exceções de hotspot (arquivo excessivamente grande) — ITEM-13

Este arquivo é a contraparte legível-por-humano do gate rodado por
`scripts/architecture/check-hotspots.ts` (`npm run check:hotspots`), seguindo o mesmo padrão já
usado neste repositório para waiver de dívida técnica (`docs/security/AUDIT_WAIVERS.md` +
`scripts/security/check-audit-waivers.ts`): uma exceção só existe se estiver registrada aqui, com
dono e prazo — nunca só como comentário solto no código ou supressão silenciosa no script.

## Regra

`scripts/architecture/check-hotspots.ts` varre `src/**/*.{ts,tsx}`, `server.ts` e `worker.ts`
(excluindo testes, `.d.ts`, `dist/`, `build/`, `android/`, `ios/`) e classifica cada arquivo por
contagem de linhas:

- **≤ 700 linhas:** OK, sem aviso.
- **701–1000 linhas:** aviso não-bloqueante (`WARN`) — sinaliza um arquivo grande, não quebra o
  gate. Hoje (2026-08-25, na branch com ITEM-07/08/09 mergeados) existem alguns arquivos nessa
  faixa — são dívida pré-existente sinalizada, não uma regressão introduzida por este item.
- **> 1000 linhas:** falha o gate (`exit 1`), a menos que o arquivo tenha uma exceção ativa **e**
  não-expirada nesta seção cobrindo um limite igual ou maior ao tamanho atual do arquivo.

`1000` foi escolhido porque é o primeiro múltiplo redondo acima do maior arquivo real do
repositório no momento em que este gate foi criado (`src/features/integrations/components/
BitrixImportPanel.tsx`, 960 linhas) — alto o suficiente para não bloquear nenhum arquivo existente
sem exceção, baixo o suficiente para pegar um hotspot novo crescendo sem controle logo depois de
nascer.

## Formato de uma exceção nova

`scripts/architecture/check-hotspots.ts` só lê blocos `### \`caminho\`` de dentro da seção
"## Exceções ativas" abaixo — copie o bloco a seguir para lá ao adicionar uma exceção nova (não
deixe o bloco de exemplo aqui nesta seção, ele não é uma exceção real e é ignorado pelo parser de
propósito por estar fora de "## Exceções ativas"):

```
### `caminho/relativo/do/arquivo.ts`

- **Limite excepcional:** N linhas (o tamanho até onde o arquivo pode crescer sem quebrar o gate)
- **Dono:** Agente NN — Nome do agente (ou pessoa, se fora do roster de agentes)
- **Motivo:** por que o arquivo precisa ficar acima do limite padrão agora, e por que não é
  possível/desejável modularizar imediatamente
- **Registrado em:** YYYY-MM-DD
- **Reavaliar até:** YYYY-MM-DD (obrigatório — uma exceção sem esta data, ou com uma data já
  vencida, faz o gate falhar mesmo que o arquivo esteja coberto pelo limite excepcional)
```

## Exceções ativas

### `src/features/commercial-intelligence/domain/CommercialIntelligence.ts`

- **Limite excepcional:** 1250 linhas
- **Dono:** maarkss1 (fora do roster de agentes)
- **Motivo:** catálogo só de tipos (`interface`/`type` dos DTOs de Inteligência Comercial), sem
  lógica: passou de 1000 linhas (1193) com forecast auto-calibrado, gargalo de funil, benchmark de
  vendedor, cenário de contratação, atribuição por canal e motivo de perda por IA. Dividir por
  subdomínio (mantendo este arquivo como barrel de re-export) é o caminho certo, mas é uma
  refatoração mecânica ampla que não cabe junto de uma correção de CI.
- **Registrado em:** 2026-09-23
- **Reavaliar até:** 2027-01-31 (renovado em 2026-12-30 na branch do PR #1350 para destravar o gate de arquitetura após o vencimento; dono maarkss1 a ratificar no G4 — arquivo segue catálogo só de tipos, 1230 linhas, dentro do limite excepcional de 1250)

### `src/features/activities/components/ActivityList.tsx`

- **Limite excepcional:** 1100 linhas
- **Dono:** Squad 40 — CRM (coordenação Agente 40 — Ravi)
- **Motivo:** cruzou 1000 linhas nos merges de 2026-12-23 que entraram na main sem o gate de
  arquitetura rodar (application gate bloqueado por secret/trivy). Modularizar a lista de
  atividades é refatoração ampla de UI que não cabe na correção de CI da Onda 01; exceção
  temporária para o gate voltar a ser executável, sem crescimento livre.
- **Registrado em:** 2026-12-24
- **Reavaliar até:** 2027-01-31

### `src/features/api-keys/components/ApiKeysPanel.tsx`

- **Limite excepcional:** 1650 linhas
- **Dono:** Agente 20 — Ciro (Backend & Contratos / API keys)
- **Motivo:** painel ADMIN de chaves nasceu acima do limite na integração de 2026-12-23
  (55e7988c) sem o gate rodar. Dividir em subcomponentes (lista, auditoria, criação) é o
  caminho, mas exige testes de UI próprios fora do escopo da estabilização da main.
- **Registrado em:** 2026-12-24
- **Reavaliar até:** 2027-01-31

### `src/features/crm/application/LeadUseCases.ts`

- **Limite excepcional:** 1500 linhas
- **Dono:** Squad 40 — CRM (coordenação Agente 40 — Ravi)
- **Motivo:** cresceu acima de 1000 linhas nas séries integradas em 2026-12-23 sem o gate
  rodar. Extrair use cases por operação é refatoração de domínio com risco de regressão;
  não cabe junto da correção de CI.
- **Registrado em:** 2026-12-24
- **Reavaliar até:** 2027-01-31

### `src/features/crm/infra/PrismaLeadRepository.ts`

- **Limite excepcional:** 1200 linhas
- **Dono:** Squad 40 — CRM (coordenação Agente 40 — Ravi)
- **Motivo:** idem LeadUseCases — acima do limite após os merges de 2026-12-23, sem gate.
  Dividir o repositório por agregado exige validação de tenancy/RLS dedicada.
- **Registrado em:** 2026-12-24
- **Reavaliar até:** 2027-01-31

### `src/features/crm360/infra/PrismaCrm360Repository.ts`

- **Limite excepcional:** 1250 linhas
- **Dono:** Squad 40 — CRM (coordenação Agente 40 — Ravi)
- **Motivo:** idem — acima do limite após os merges de 2026-12-23, sem gate. Dividir por
  agregado (deals, documentos, itens) exige validação de tenancy/RLS dedicada.
- **Registrado em:** 2026-12-24
- **Reavaliar até:** 2027-01-31

### `src/features/mobile/offlineSync.service.ts`

- **Limite excepcional:** 1400 linhas
- **Dono:** Agente 85 — Bóris (offline/RxDB)
- **Motivo:** o serviço cruzou 1000 linhas (958 → 1342) no PR #1329 ao incorporar escopo
  tenant:usuário, conflito 409/resolveConflict, persistência serializada e expurgo total
  multi-escopo sobre a guarda ID223 — correções de isolamento entre contas que não podem
  esperar uma modularização. Extrair persistência/conflito para módulos próprios
  (`offlineQueuePersistence`, `offlineConflict`) mantendo a API pública é o caminho, com
  testes de regressão dedicados fora do escopo deste PR de correção.
- **Registrado em:** 2027-01-01
- **Reavaliar até:** 2027-01-31

Removidas em 2026-12-10 (DEM-20261210-HOTSPOTS-MODULARIZACAO, branch
`agente/modularizacao-hotspots-705`): as exceções de
`src/features/crm/components/LeadDetailDrawer.tsx` (1057 → 537 linhas),
`src/features/landing/components/pillars/PillarRegistry.tsx` (1402 → 786),
`src/features/landing/pages/Landing360.tsx` (3182 → 450) e
`src/features/landing/pages/Landing360Impeccable.tsx` (1020 → 852) — todos abaixo de
1000 linhas após a modularização mecânica, sem mudança visual ou de comportamento.
As 4 exceções haviam sido registradas na `main` pelo #567 (2026-12-09) e foram removidas
neste rebase sobre `ceca45a4`, pois os arquivos já estavam abaixo de 1000 linhas.

## Débito conhecido, abaixo do limite de falha (sem exceção necessária)

Arquivos na faixa de aviso (701–1000 linhas) no momento em que este gate foi criado — não
requerem exceção porque não quebram o gate, só ficam registrados aqui para não serem
"descobertos" de novo como achado novo em uma auditoria futura. `BitrixImportPanel.tsx` e
`CadenceHub.tsx` saíram desta lista em 2026-08-29 por já terem cruzado 1000 linhas — ver
"Exceções ativas" acima. `SwarmDashboard.tsx` saiu em 2026-10-25 pelo mesmo motivo (1018 linhas).

- `src/features/market-intelligence/server/accountIntelligence.service.ts` (857 linhas)
- `src/features/intelligence/components/SwarmDashboard.tsx` (modularizado em 2026-11-10: 933 linhas, meta < 1000 atingida)
- `src/features/crm/components/LeadDetailDrawer.tsx` (modularizado em 2026-12-10: 537 linhas, meta < 1000 atingida — DEM-20261210-HOTSPOTS-MODULARIZACAO)
- `src/components/CrmBoard.tsx` (modularizado em 2026-11-12: 886 linhas + `CrmBoardToolbar.tsx`; nova extração em 2026-11-15 para `useCrmBoardBatchActions`/`useCrmBoardUrlParams` em `src/hooks/` — 687 linhas, abaixo do limite de aviso)

Se qualquer um desses cruzar 1000 linhas num PR futuro sem uma exceção registrada acima, o gate
bloqueia normalmente — esta lista é só contexto, não é uma isenção.
