# Guardrails PII — observação (shadow) + harness sintético

Agente 77 Gaia, Blueprint 45 item 13. Lote de observação: **não bloqueia
produção, não processa texto real, não altera nenhum envio.**

## O que entra

- `pii-observation.ts` — `observePii()` analisa com os reconhecedores BR
  (P4) e devolve só contagens por entidade/banda (ação × revisão) e
  divergência vs. legado quando informada. Nunca lança, nunca bloqueia,
  nunca devolve texto, span ou valor. Falha vira relatório contável
  (`ok: false` + `errorCode`).
- `pii-harness.ts` — métricas puras sobre documentos sintéticos anotados:
  span exato por entidade, vazamento Tier 1, FP/100 negativos, preservação,
  Wilson do recall e latência. Relatório só com contagens e ids.
- `__tests__/pii-observation-harness.test.ts` — dourados sintéticos,
  regressão R1 (token codificado repetido), banda de revisão CEP/placa,
  falha injetada, mutante que perde CPF (prova de que o harness falha) e
  determinismo.

## O que não entra (decisões seguintes)

- **Nenhuma ligação em caminho de produção.** Shadow sobre tráfego real é
  tratamento de dado pessoal e exige decisão separada (base legal,
  retenção, caminho piloto nomeado). O uso previsto é replay/canário
  sintético; enforce segue sendo `prepareForExternalProvider`
  (fail-closed), em lote próprio após G4 e decisão do Marcelo.
- Sem sidecar Presidio, sem NER spaCy (CC BY-SA sem adoção), sem dado real.
- Dataset adversarial grande e anotação independente são a fase seguinte
  do harness (desenho em `preparacao/77-presidio-harness.md`); os dourados
  daqui provam o instrumento, não generalização em texto livre.

## Base e dependência

Este lote parte do commit da Fase 0/1 da Íris (CEP/placa sem contexto em
banda de revisão + correções da validação sintética), publicado em
rascunho no PR #801 sobre a main `adab06b0`. Se o #801 mergear, este lote
rebaseia sobre a main nova; o diff próprio são só os arquivos acima mais
o export em `index.ts`.
