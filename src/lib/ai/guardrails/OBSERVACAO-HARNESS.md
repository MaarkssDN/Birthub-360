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

## Falsos positivos (corpus sintético, seed 20261213)

`evaluateFalsePositives()` + `__tests__/pii-false-positives.test.ts`:
300 documentos de negativos duros em 4 categorias + 4 de política pendente.

- Comercial/operacional (pedido, protocolo, SKU, UUID interno, reunião,
  valor, versão, rastreio, 0800, cidade): **0 ação, 0 revisão**.
- Formato sem contexto (CEP/placa/RG) e checksum inválido sem contexto:
  **0 ação**, só banda de revisão (custo de fila, não redação).
- Documento fiscal: achado real do corpus — fragmento de chave NF-e em
  grupos 4x4 passa no Luhn por acaso e virava `CREDIT_CARD` acionável.
  Correção: contexto fiscal (`nota fiscal`/`nfe`/`danfe`/`chave de
  acesso`) rebaixa para revisão, salvo contexto explícito de cartão.
  Depois da correção: **0 ação** na categoria.
- Política de preservação pendente, contada à parte: e-mail genérico/
  placeholder (2), empresa após gatilho `cliente` virando `PERSON` (1) e
  endereço comercial virando `ADDRESS` (1) caem na banda de ação hoje.
  Preservar ou não é decisão do Marcelo; o harness não maquia o número.

Ressalvas do G4 (`4a58344d`): R1 — report-only não vira permanente por
inércia; critério/prazo de enforce volta ao Marcelo com estes números.
R2 — métricas só com contadores, sem conteúdo PII (já é o desenho).
