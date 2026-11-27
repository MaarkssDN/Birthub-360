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

### `src/features/landing/pages/Landing360.tsx`

- **Limite excepcional:** 3500 linhas
- **Dono:** Agente 36 — Léo (Landing Pages e Conversão, Squad 30)
- **Motivo:** Nova landing page 360 integrada ao portal comercial e vitrine visual (3191 linhas: gaveta de navegação mobile, links de conformidade, pipeline unificado, atração magnética, levitação parallax e modal de acesso). Contingência formal aprovada na Auditoria de Segurança e Arquitetura da Onda 2 (`docs/security/AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md` §4) para fatiamento de seções em `src/features/landing/components/sections/` até o fechamento da janela pós-Onda 4.
- **Registrado em:** 2026-10-07
- **Atualizado em:** 2026-11-26
- **Reavaliar até:** 2026-12-14

### `src/features/landing/pages/Landing360Impeccable.tsx`

- **Limite excepcional:** 1050 linhas
- **Dono:** Agente 36 — Léo / Agente 33 — Célia (Landing Pages e Design System, Squad 30)
- **Motivo:** O formatador do Biome no PR #220 reformatou o arquivo (384 linhas com linhas longas na main → 1021 linhas após quebras automáticas), cruzando o limite rígido de 1000 sem mudança de lógica. Limite excepcional mantido apertado (1050) sob a contingência formal da Auditoria Onda 2 (`docs/security/AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md` §4) até a extração de blocos visuais estáticos na janela pós-Onda 4.
- **Registrado em:** 2026-11-11
- **Atualizado em:** 2026-11-26
- **Reavaliar até:** 2026-12-14

### `src/features/integrations/bitrix/service/extraction.ts`

- **Limite excepcional:** 1100 linhas
- **Dono:** Agente 52 — Lino (Extrações Batch e Paginação Bitrix24, Squad 50)
- **Motivo:** Motor de extração incremental, cursor pagination e streaming de dados Bitrix24 (1042 linhas). Contingência formal aprovada na Auditoria Onda 2 (`docs/security/AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md` §4) para separação modular de paginação, buffer streaming e parsing na janela pós-Onda 4.
- **Registrado em:** 2026-10-08
- **Atualizado em:** 2026-11-26
- **Reavaliar até:** 2026-12-14

### `src/features/commercial-intelligence/domain/CommercialIntelligence.ts`

- **Limite excepcional:** 1250 linhas
- **Dono:** Agente 49 — Malu (BI Comercial e Cohort Analytics, Squad 40)
- **Motivo:** Catálogo puro de tipos (`interface`/`type` dos DTOs de Inteligência Comercial, 1231 linhas), sem código executável em runtime: inclui forecast auto-calibrado, gargalo de funil, benchmark de vendedor, cenário de contratação, atribuição por canal e motivo de perda por IA. Contingência formal (`docs/security/AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md` §4) para divisão mecânica de tipos por subdomínio mantendo barrel de re-export até a janela pós-Onda 4.
- **Registrado em:** 2026-09-23
- **Atualizado em:** 2026-11-26
- **Reavaliar até:** 2026-12-14

### `src/features/prospecting/outbound/server/routes/leads.routes.ts`

- **Limite excepcional:** 1500 linhas
- **Dono:** Agente 43 — Amon (Prospecção Outbound e Lead Scoring, Squad 40)
- **Motivo:** Modularizado na campanha techdebt-2026-09-29 (reduzido de 3614 para 1440 linhas atuais). Contingência formal (`docs/security/AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md` §4) em coordenação com o Agente 41 (Cadu) para extração dos handlers secundários de exportação/importação de leads na janela pós-Onda 4.
- **Registrado em:** 2026-09-29
- **Atualizado em:** 2026-11-26
- **Reavaliar até:** 2026-12-14

### `src/features/voice-hub/components/design-system/index.tsx`

- **Limite excepcional:** 1200 linhas
- **Dono:** Agente 65 — Lena (Voice Hub UI e Landing Inovadora, Squad 60)
- **Motivo:** Catálogo de componentes de design system do Voice Hub (1099 linhas), convertido para re-export canônico na campanha techdebt-2026-09-29. Contingência formal (`docs/security/AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md` §4) para desmembramento do barrel por sub-pastas de áudio, discador e controles na janela pós-Onda 4.
- **Registrado em:** 2026-09-28
- **Atualizado em:** 2026-11-26
- **Reavaliar até:** 2026-12-14

### `src/features/intelligence/routes/intelligence.routes.ts`

- **Limite excepcional:** 1100 linhas
- **Dono:** Agente 76 — Dex / Agente 70 — Orion (Motor de Automações e Governança de IA, Squad 70)
- **Motivo:** Rotas agregadas de swarms, prompts, automações e telemetria de agentes (1054 linhas). Contingência formal (`docs/security/AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md` §4) para decomposição em sub-routers por domínio (`swarm.routes.ts`, `eval.routes.ts`, `agent.routes.ts`) até a janela pós-Onda 4.
- **Registrado em:** 2026-10-03
- **Atualizado em:** 2026-11-26
- **Reavaliar até:** 2026-12-14

### `src/features/market-intelligence/server/marketIntelligenceCompany.service.ts`

- **Limite excepcional:** 1020 linhas
- **Dono:** Agente 74 — Luca / Agente 43 — Amon (Copiloto Comercial e Inteligência de Mercado, Squads 70/40)
- **Motivo:** A formatação de linhas longas no PR #741 elevou a contagem de 994 para 1016 linhas sem mudança funcional. Contingência formal (`docs/security/AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md` §4) com teto estrito de 1020 linhas para extração cirúrgica de queries auxiliares e parsers B2B até a janela pós-Onda 4.
- **Registrado em:** 2026-10-14
- **Atualizado em:** 2026-11-26
- **Reavaliar até:** 2026-12-14

### `src/lib/voice-hub/services/workflowRuntimeService.ts`

- **Limite excepcional:** 1500 linhas
- **Dono:** Agente 60 — Aurora / Agente 61 — Nando (Coordenador de Voz & Omnichannel e Discador VoIP/SIP, Squad 60)
- **Motivo:** Motor legado de execução de fluxos de chamada telefônica (IVR/URAs, 1437 linhas) sob preservação temporária ordenada em `.agents/MATRIZ_PROPRIEDADE.md`. Contingência formal (`docs/security/AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md` §4) para decomposição de transição de nós e adapters TTS/STT ou decommission até a janela pós-Onda 4.
- **Registrado em:** 2026-09-24
- **Atualizado em:** 2026-11-26
- **Reavaliar até:** 2026-12-14

### `src/features/crm/components/LeadDetailDrawer.tsx`

- **Limite excepcional:** 1100 linhas
- **Dono:** Agente 40 — Ravi / Agente 41 — Cadu (Coordenador de CRM & Receita e Leads/Contatos/Contas, Squad 40)
- **Motivo:** O drawer de detalhes do lead reúne abas de informações da empresa, contatos, atividades, histórico e enriquecimento em um único componente coeso (1052 linhas). Contingência formal (`docs/security/AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md` §4) para extração das abas (`CompanyTab`, `ContactsTab`, `TimelineTab`) em componentes filhos até a janela pós-Onda 4.
- **Registrado em:** 2026-10-16
- **Atualizado em:** 2026-11-26
- **Reavaliar até:** 2026-12-14

### `src/features/landing/components/pillars/PillarRegistry.tsx`

- **Limite excepcional:** 1450 linhas
- **Dono:** Agente 36 — Léo / Agente 33 — Célia (Landing Pages e Design System, Squad 30)
- **Motivo:** Registro central dos 8 pilares editoriais oficiais do Birth Hub 360° (1403 linhas), já reduzido de 1773 para 1403 linhas com a extração de `HubComercialViewer.tsx`, `MercadoViewer.tsx` e `OrquestracaoViewer.tsx` em `src/features/landing/components/pillars/viewers/`. Contingência formal (`docs/security/AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md` §4) para extração dos 5 visualizadores restantes até a janela pós-Onda 4.
- **Registrado em:** 2026-11-07
- **Atualizado em:** 2026-11-26
- **Reavaliar até:** 2026-12-14




## Débito conhecido, abaixo do limite de falha (sem exceção necessária)

Arquivos na faixa de aviso (701–1000 linhas) no momento em que este gate foi criado — não
requerem exceção porque não quebram o gate, só ficam registrados aqui para não serem
"descobertos" de novo como achado novo em uma auditoria futura. `BitrixImportPanel.tsx` e
`CadenceHub.tsx` saíram desta lista em 2026-08-29 por já terem cruzado 1000 linhas — ver
"Exceções ativas" acima. `SwarmDashboard.tsx` saiu em 2026-10-25 pelo mesmo motivo (1018 linhas).

- `src/features/market-intelligence/server/accountIntelligence.service.ts` (857 linhas)
- `src/features/intelligence/components/SwarmDashboard.tsx` (modularizado em 2026-11-10: 933 linhas, meta < 1000 atingida)
- `src/features/crm/components/LeadDetailDrawer.tsx` (726 linhas)
- `src/components/CrmBoard.tsx` (modularizado em 2026-11-12: 886 linhas + `CrmBoardToolbar.tsx`; nova extração em 2026-11-15 para `useCrmBoardBatchActions`/`useCrmBoardUrlParams` em `src/hooks/` — 687 linhas, abaixo do limite de aviso)

Se qualquer um desses cruzar 1000 linhas num PR futuro sem uma exceção registrada acima, o gate
bloqueia normalmente — esta lista é só contexto, não é uma isenção.
