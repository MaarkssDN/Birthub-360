# Handoff — Catálogo comercial: entitlements e organization-modules (C5 / ONDA-041)

De: 00 — Astra (Coordenador Global)
Para: 27 — Vic (Entitlements, Planos e Feature Flags)
Onda: catálogo 21 módulos — H-02 (ver 39-HANDOFFS-C5-CATALOGO-21.md)
Status: PARCIALMENTE LIBERADO — 
ATUALIZACAO 29/11 (deliberacao item 8): liberada a atividade preparatoria de confirmacao/read-only deste dominio. Escrita de codigo/schema/migrations permanece condicionada a ONDA-041 + autorizacao especifica do Agente 00.
Prioridade: normal (documental; sem código)

## Contexto

O catálogo comercial de 21 SKUs está registrado em
`D:\PRESERVACAO\BIRTHUB360_OPERACAO_GLOBAL_CONSOLIDACAO_E_EXECUCAO\38-REGISTRO-OWNERS-E-CRITERIOS-CATALOGO-21.md`
e `38-MATRIZ-MODULOS-21.csv`. Regra fixa: SKU = somente entitlement, sem preço
(planTier vazio). Orgs legadas sem `organization.modules` configurado mantêm
tudo ativo (decisão já tomada — não reabrir).

## Escopo do handoff (somente confirmação documental)

Você é o lease de `src/features/organization-modules/**`,
`src/features/module-access/**` e `src/config/module-catalog.ts`. Pedimos:

1. Confirmar que o modelo suporta os 21 SKUs como entitlement sem preço.
2. Confirmar o comportamento de org legada sem configuração (tudo ativo).
3. Registrar divergências para a ONDA-041/037 — ex.: chave de módulo ausente,
   fallback incorreto, acoplamento com billing.
4. NÃO criar motor de cobrança nem lógica de preço — fora de escopo por decisão.

## Resposta esperada

Achados ou "sem divergências", ao Agente 00, anexados ao relatório da ONDA-041.
Auditor de qualquer implementação: Agente 09 (Silas).
