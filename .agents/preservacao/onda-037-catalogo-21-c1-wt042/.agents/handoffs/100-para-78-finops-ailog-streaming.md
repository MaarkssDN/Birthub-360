- De: 100-Catarina (sessão secundária ONDA-034)
- Para: 78-Oz (FinOps de IA e Orçamento de Tokens — `src/lib/ai/finops/**`)
- Onda: ONDA-034
- Status: aberto
- Prioridade: alto

## Problema

Streaming de IA não grava `AILog` (ONDA-014 T08 — P0): `streaming-fallback.ts` consome
tokens sem chamar `logAiUsage`, logo o teto mensal (`budget.ts` /
`AI_MONTHLY_BUDGET_USD`) subconta todo o consumo das superfícies de streaming.
Adicionalmente `AI_MONTHLY_BUDGET_USD` consta só em `.env.example:409`, ausente do `.env`
efetivo — proteção global de orçamento efetivamente inativa. Outros achados T08:
`FinOpsTelemetryService` com buffer volátil sem persistência; savings do semanticCache
hardcoded (150/200 tokens); quota check sem `estimatedTokens`; nenhum eval de prompts
automatizado (promptfoo ausente; 18 `promptId` do PROMPT_REGISTRY sem eval).

## Arquivo(s) envolvido(s)

- `src/lib/ai/**` streaming-fallback / budget / finops (dono: Squad 70 / Agente 78)
- `.env` / `.env.example` (config — verificar com 90-Hélio/98-Safira se aplicável)

## Alteração necessária

1. Chamar `logAiUsage` no caminho de streaming (mesmo contrato de accounting do
   caminho não-streaming).
2. Adicionar `AI_MONTHLY_BUDGET_USD` ao `.env` de deploy/homologação com valor
   deliberado (não inventar valor — registrar decisão).
3. (P2, pode ficar para onda seguinte) persistir FinOpsTelemetryService; corrigir
   savings hardcoded; incluir estimatedTokens no quota check.

## Teste esperado

- Teste unitário: chamada streaming → registro AILog com tokens/custo equivalentes ao
  não-streaming; budget check contabiliza consumo streaming.

## Contexto adicional

- Relatório: `32-ONDAS-DE-EXECUCAO/ONDA-014/RELATORIOS/ONDA-014-T08-finops-evals.md`.
- Classe no inventário ONDA-034: CORRIGIR.

## Resolução
(Preenchido pelo destinatário.)
