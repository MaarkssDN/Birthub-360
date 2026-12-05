# Handoff — Catálogo comercial: schema Prisma do catálogo (C5 / ONDA-041)

De: 00 — Astra (Coordenador Global)
Para: 11 — Pietro (Schema Prisma e Modelagem)
Onda: catálogo 21 módulos — H-04 (ver 39-HANDOFFS-C5-CATALOGO-21.md)
Status: PARCIALMENTE LIBERADO — 
ATUALIZACAO 29/11 (deliberacao item 8): liberada a atividade preparatoria de confirmacao/read-only deste dominio. Escrita de codigo/schema/migrations permanece condicionada a ONDA-041 + autorizacao especifica do Agente 00.
Prioridade: normal (documental; sem código, sem migração)

## Contexto

O catálogo comercial de 21 SKUs está registrado em
`D:\PRESERVACAO\BIRTHUB360_OPERACAO_GLOBAL_CONSOLIDACAO_E_EXECUCAO\38-REGISTRO-OWNERS-E-CRITERIOS-CATALOGO-21.md`
e `38-MATRIZ-MODULOS-21.csv`. Você é o lease de `prisma/schema.prisma` (escopo
catálogo: `organization.modules` e modelos relacionados).

## Escopo do handoff (somente confirmação documental)

1. Confirmar que o schema suporta os 21 SKUs como entitlement sem preço, sem
   migração destrutiva.
2. Se a ONDA-037 identificar necessidade de mudança de schema, o pedido escala
   ao Agente 00 ANTES de qualquer alteração — este handoff não autoriza
   migração. Propriedade de `prisma/migrations/**` é do 12-Vera, acionado só
   após deliberação.
3. Apontar divergências (ex.: enum de módulos incompleto, campo de preço
   indevido) para a ONDA-041.

## Resposta esperada

Achados ou "sem divergências", ao Agente 00, anexados ao relatório da ONDA-041.
Auditor de qualquer implementação: Agente 09 (Silas).
