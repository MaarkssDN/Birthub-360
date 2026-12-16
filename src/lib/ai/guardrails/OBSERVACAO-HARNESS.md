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

## Shadow replay sintético (3 rodadas)

`__tests__/pii-shadow-replay.test.ts`, seeds 20261214–16, 150 documentos
por rodada (60 Tier 1, 40 negativos, 30 review, 20 política), legado =
`detectPII` atual, observação report-only. Resultado idêntico nas 3
rodadas: 150/150 observações ok, 0 falhas, divergência 122 agree /
28 p4Only / 0 legacyOnly por rodada. Divergência explicada por estrato:
Tier 1 p4Only 15 = chave Pix EVP que o legado não bloqueia; política
p4Only 13 = `PERSON` 7 + `ADDRESS` 6 que o legado não detecta (preservação
pendente); negativos e review 100% agree sem ação. Falha injetada no
shadow não propaga nem altera o veredito legado. Isto cumpre o piso de
3 rodadas de replay sintético do plano; shadow com tráfego real e
enforce continuam decisão do Marcelo, com critério/prazo (R1 do G4)
voltando a ele com estes números.

## Módulos da sequência shadow→enforce

- `pii-enforce-pilot.ts` — piloto isolado sintético, desligado por padrão.
- `pii-shadow-daily.ts` — dia sintético, critério único e semana simulada.
- `pii-shadow-ledger.ts` — livro auditável dos 7 dias corridos.
- `pii-parecer-draft.ts` — minuta do parecer a partir do livro.
- `SHADOW-LEDGER.json`, `PARECER-MINUTA.md`, `SHADOW-RUNBOOK.md`,
  `ENFORCE-PROPOSTA.md` — registro, minuta, operação e proposta.

Limiares do critério único cobertos em teste nos valores exatos e acima.

Livro em 1/7; nenhum dia antecipado.

Sem sidecar Presidio nesta frente.

Produção NO-GO nesta frente.

CI verde só no head exato.

Divergência revisada antes do enforce.

SHA do livro validado na escrita.
