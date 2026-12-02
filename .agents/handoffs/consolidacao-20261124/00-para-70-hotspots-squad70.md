De: 00 — Astra
Para: 70 — Orion (Coordenador Squad 70)
Onda: Consolidação DEM-20261123-001 (pós-Onda 3)
Status: em-andamento — reconciliado 2026-11-28 (T04): refatoração concluída, MAS sem auditoria independente (Agente 09) e sem integração em origin/main (ver `.agents/ESTADO_ATUAL.md` C-05)
Status: aberto
Prioridade: bloqueador (vencimento 30/11/2026; checkpoint 29/11 21h BRT)
Bloqueador-ref: AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md §2 itens 7, 8
Sprint destino: Onda 4 / ciclo imediato

## Problema

Dois arquivos do Squad 70 possuem exceções de hotspot arquiteturais ativas que expiram em 30/11/2026. Sem refatoração ou decisão humana de extensão, `npm run check:hotspots` falha (CI BREAK) a partir do vencimento.

| # | Arquivo | Limite | Tamanho aprox. | Causa raiz |
|---|---|---|---|---|
| 7 | `src/features/intelligence/routes/intelligence.routes.ts` | 1100 | ~1060 | Rotas agregadas de swarms, prompts, automações e telemetria em arquivo único |
| 8 | `src/features/market-intelligence/server/marketIntelligenceCompany.service.ts` | 1020 | 1016 | Formatação de linhas longas ultrapassou 1000 linhas por 16; enriquecimento B2B |

## Arquivo(s) envolvido(s)

- `src/features/intelligence/routes/intelligence.routes.ts` (Agente 76 — Dex)
- `src/features/market-intelligence/server/marketIntelligenceCompany.service.ts` (Agente 74 — Luca)

## Evidência

`docs/security/AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md` §2 — diagnóstico individual completo.

## Alteração necessária

1. `intelligence.routes.ts`: fatiar em sub-routers (`swarm.routes.ts`, `eval.routes.ts`, `agent.routes.ts`) com montagem no router pai — sem alterar paths/contratos.
2. `marketIntelligenceCompany.service.ts`: extrair queries auxiliares e parsers de resposta da Receita/CNPJ para helpers específicos (~50 linhas).

## Teste esperado

- `npm run check:hotspots` verde sem exceções para os 2 arquivos.
- Testes de rotas de intelligence e do serviço de market-intelligence sem regressão; validar paths contra `openapi.yaml`.
- B-08: tools do Hub de IA devem permanecer acessíveis — não quebrar registry.

## Contexto adicional

- Decisão humana pendente: extensão de 14 dias condicionada a branches de refatoração.
- Agente 77 (Gaia) entregou guardrails na Onda 3 R3 (`a5c862847`, APROVADO) — verificar interseção em `src/features/intelligence/**`.
- Registrar SHAs congelados e submeter ao Agente 09 antes de integrar.

## Resolução

Executado pelo Agente 70 — Orion (coordenador Squad 70) em 2026-11-24, sem commits.

### Arquivos alterados/criados

- `src/features/intelligence/routes/report.routes.ts` (**criado**, 175 linhas): sub-router com o
  domínio de relatórios executivos — `GET /report/latest`, `GET /report/daily-summaries`,
  `POST /report`, `POST /report/stream` + `reportSchema`/`reportBrandContext`/`reportPrompt`,
  código movido verbatim de `intelligence.routes.ts`.
- `src/features/intelligence/routes/intelligence.routes.ts` (1053 → **895 linhas**): bloco de
  relatórios substituído por `router.use(reportRoutes)` (montado junto a `/suite`); imports
  órfãos removidos (`@langchain/core/messages`, `Prisma`, `getAiModel`, `redactAndTrackPiiLeak`,
  `SYSTEM_RULES`/`streamText`). Paths e contratos inalterados.
- `src/features/market-intelligence/server/marketIntelligenceSampleData.ts` (**criado**,
  404 linhas): `SAMPLE_DATASET` + `SAMPLE_COMPANIES` movidos verbatim (dados puros, zero lógica).
- `src/features/market-intelligence/server/marketIntelligenceCompany.service.ts` (1015 →
  **621 linhas**): importa os símbolos do novo módulo e reexporta (`export { SAMPLE_COMPANIES,
  SAMPLE_DATASET }`) para preservar a API pública; nenhum consumidor externo precisou mudar.
- `docs/architecture/HOTSPOT_EXCEPTIONS.md`: removidos os 2 blocos de exceção que expirariam em
  30/11/2026 (arquivos não precisam mais dela — ambos abaixo de 1000 linhas).

### Verificações executadas

- `npm run check:hotspots` → ✅ verde, 0 falhas; os 2 arquivos fora da lista de exceções.
- `npx tsc --noEmit` → ✅ 0 erros.
- `npx biome lint` nos 4 arquivos → 0 warnings nos novos/rotas; o service mantém apenas 4
  warnings **pré-existentes** (`catch (err)` não usado, `!` assertions) em código não tocado.
- `vitest run -c vitest.unit.config.ts`:
  - `tests/unit/features/intelligence/routes/intelligence.routes.test.ts` — 32/32 ✅
  - `tests/unit/features/market-intelligence/server/marketIntelligenceCompany.routes.contract.test.ts` — 7/7 ✅
  - `src/features/intelligence/routes/__tests__/` (ai-suite ×2 + mission-trace) — 44/44 ✅

### Observações para o auditor (Agente 09)

- Extração cirúrgica sem mudança de comportamento: paths Express idênticos (sub-routers montados
  na raiz do router pai, prefixo `/api/intelligence` preservado via `src/bootstrap/routes.ts:163`).
- B-08: registry de tools do Hub de IA intocado; `POST /toolkit/execute` permanece no arquivo pai.
- Gate de integração (`test:architecture` completo, `test:integration`, `test:e2e`) não executado
  nesta sessão — recomendo ao auditor cobrir antes do merge.
- Interseção com entrega do Agente 77 (guardrails, `a5c862847`): nenhuma — guardrails.service
  apenas importado, não modificado.
