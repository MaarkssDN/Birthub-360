# Handoff — Catálogo comercial: confirmação de navegação (C5 / ONDA-041)

De: 00 — Astra (Coordenador Global)
Para: 31 — Noa (App Shell, Navegação e Layout)
Onda: catálogo 21 módulos — H-01 (ver 39-HANDOFFS-C5-CATALOGO-21.md)
Status: PARCIALMENTE LIBERADO — 
ATUALIZACAO 29/11 (deliberacao item 8): liberada a atividade preparatoria de confirmacao/read-only deste dominio. Escrita de codigo/schema/migrations permanece condicionada a ONDA-041 + autorizacao especifica do Agente 00.
Prioridade: normal (documental; sem código)

## Contexto

O catálogo comercial de 21 SKUs foi registrado em
`D:\PRESERVACAO\BIRTHUB360_OPERACAO_GLOBAL_CONSOLIDACAO_E_EXECUCAO\38-REGISTRO-OWNERS-E-CRITERIOS-CATALOGO-21.md`
e a matriz completa em `38-MATRIZ-MODULOS-21.csv`. Decisões fixas: os 11 pilares de
navegação (P01–P08, M09–M11) são UX e permanecem intactos; os 21 módulos são o
catálogo comercial (somente entitlement, sem preço). `/app/propostas` pertence a
`propostas-contratos`; `commercial_intelligence` = `hub-inteligencia`.

## Escopo do handoff (somente confirmação documental)

Você é o lease de `src/components/layout/moduleRegistry.ts`, `ModuleRail.tsx`,
`moduleThemes.ts`, `ModuleNavPanel.tsx` e `src/App.tsx` (layouts). Pedimos:

1. Confirmar que a taxonomia de 11 pilares está intacta e distinta do catálogo
   de 21 SKUs.
2. Apontar divergências documentais de navegação para a ONDA-041 (ex.: rótulos,
   agrupamentos, rotas que não batem com `38-MATRIZ-MODULOS-21.csv`).
3. NÃO alterar código de navegação — isso pertence às ONDA-038/039/040, que
   executam em sequência e nunca em paralelo.

## Resposta esperada

Achados ou "sem divergências", enviados ao Agente 00 e anexados ao relatório da
ONDA-041. Auditor de qualquer implementação futura: Agente 09 (Silas).
