# Handoff — Catálogo comercial: contratos do catálogo (C5 / ONDA-041)

De: 00 — Astra (Coordenador Global)
Para: 21 — Zara (Contratos de API, OpenAPI e Schemas Zod)
Onda: catálogo 21 módulos — H-03 (ver 39-HANDOFFS-C5-CATALOGO-21.md)
Status: PARCIALMENTE LIBERADO — 
ATUALIZACAO 29/11 (deliberacao item 8): liberada a atividade preparatoria de confirmacao/read-only deste dominio. Escrita de codigo/schema/migrations permanece condicionada a ONDA-041 + autorizacao especifica do Agente 00.
Prioridade: normal (documental; sem código)

## Contexto

O catálogo comercial de 21 SKUs está registrado em
`D:\PRESERVACAO\BIRTHUB360_OPERACAO_GLOBAL_CONSOLIDACAO_E_EXECUCAO\38-REGISTRO-OWNERS-E-CRITERIOS-CATALOGO-21.md`
e `38-MATRIZ-MODULOS-21.csv`. Decisões fixas de contrato: 21 SKUs + 2 candidatos
(customer-success, financeiro) que NÃO entram no total oficial; `voz-telefonia` e
`mobile-field` permanecem "em breve"; `propostas-contratos` cobre `/app/propostas`
e `/app/editor`; `hub-inteligencia` cobre `/app/commercial_intelligence`.

## Escopo do handoff (somente confirmação documental)

Você é o lease de `src/config/product-modules.ts`, dos schemas Zod do catálogo e
de `docs/openapi.yaml` (escopo catálogo). Pedimos:

1. Garantir que o contrato reflita 21 SKUs + 2 candidatos pendentes, sem drift
   entre frontend, backend e OpenAPI.
2. Apontar divergências para a ONDA-041 — ex.: SKU ausente no schema, status
   divergente (ativo/parcial/em breve), rota documentada que não existe.
3. NÃO alterar contratos de outros domínios; mudança de contrato de catálogo
   pertence às ondas 037–041 com aprovação do Agente 00.

## Resposta esperada

Achados ou "sem divergências", ao Agente 00, anexados ao relatório da ONDA-041.
Auditor de qualquer implementação: Agente 09 (Silas).
