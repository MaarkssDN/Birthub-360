# Avaliação documental NER — Yara/Gaia (item 7, decisões Marcelo 19/12/2026 11:31 BRT)

- Missão: `DSP-H70-YARA-GAIA-NER-AVALIACAO-DOCUMENTAL-20261219`
- Lock: `LCK-H70-YARA-GAIA-NER-AVALIACAO-DOCUMENTAL-20261219`
- Dona: 😊 75 YARA (H70) · MOD-04: Gaia 77/guardrails
- Prazo: 20/12/2026 12:00 BRT · Base conferida: `b4a2db21116eaf95097541e305e690d3aa978c8e`
- Escopo cumprido: só avaliação documental. **Nada contratado, nenhum dado real usado,
  nenhum modelo baixado/executado, custo R$ 0.** Preço de serviço externo não é
  estimado aqui — sem cotação, qualquer número seria inventado.

## Estado atual conferido na pilha (heurística R$ 0)

- `src/lib/ai/nlp/conversationSummary.ts` (2.145 linhas): `redactBasicPii` combina
  os spans PERSON/ADDRESS do recognizer BR com heurística local de nome/endereço
  livres (listas auditáveis: prenomes comuns/ambíguos, stoplists, descritores,
  advérbios/locuções entre auxiliar e infinitivo). Consumidores vivos:
  WhatsApp (`conversation-intelligence.service.ts`) e e-mail
  (`emailIntentClassifier.ts`).
- `src/lib/ai/guardrails/pii-recognizers-br.ts`: reconhecedores estruturados
  (CPF/CNPJ/cartão/PIX/RG/CEP/placa com checksum/contexto) + PERSON/ADDRESS por
  gatilho/contexto. O próprio módulo declara: **não é NER**; nome sem gatilho ou
  sem caixa pode escapar; dado sensível (LGPD art. 5º, II) não é detectado;
  redigir não é anonimizar nem cria base legal. Registra ainda que o ganho do
  spike Presidio veio dos reconhecedores estruturados, não do NER, e que modelo
  spaCy pt (CC BY-SA 4.0) **não é adotado sem análise jurídica**.
- `src/shared/security/piiRedaction.ts`: só CPF/e-mail/telefone por regex —
  nome/endereço livres não passam por essa camada.
- Evidência da heurística: suíte `conversationSummary.test.ts` em 197/197 no
  head base (entrega advérbio-9); recognizer BR com 22 casos próprios.
- Residual conhecido da heurística: prenome fora das listas, nome sem gatilho/
  contexto forte, concordante puro instituição/objeto+sobrenome, cidade sem
  contexto e marco comercial arbitrário podem escapar (falso-negativo); a
  manutenção é por lote auditável, com custo de engenharia recorrente, não de
  runtime.

## Opções avaliadas

### A. Manter heurística determinística R$ 0 (estado atual)
- Custo: zero de runtime/licença; custo recorrente é manutenção das listas.
- Precisão: alta nos padrões listados (determinística, testável caso a caso,
  falso-positivo controlado por stoplist); recall limitado fora das listas.
- LGPD: dado não sai do processo; sem novo operador; risco residual é o
  falso-negativo já declarado.
- Latência/operação: desprezível, sem dependência nova, sem download de modelo.

### B. NER local open-source (sem custo por chamada)
- Variantes: modelo spaCy pt (exige análise jurídica CC BY-SA 4.0, já
  registrada no recognizer) ou modelo token-classification ONNX via
  `@xenova/transformers`, dependência **já presente** no `package.json` e usada
  localmente em embeddings/reranker — não é dependência nova, mas o modelo NER
  em si seria artefato novo (download, tamanho, licença e procedência a validar).
- Custo qualitativo: zero por chamada; custo real é infra (CPU/memória por
  inferência, cold start, empacotamento do modelo) e engenharia de integração.
- Precisão: generaliza nome raro/sem gatilho melhor que lista; em texto de
  WhatsApp em caixa baixa, com gíria e prenome ambíguo (Clara/Rosa/Marco),
  falso-positivo e falso-negativo são esperados — **sem benchmark local, nenhum
  número de recall/precisão é afirmado**.
- LGPD: melhor que nuvem (dado não sai); ainda exige cuidado com log do que foi
  detectado (span detectado também é dado pessoal) e retenção.

### C. NER/PII como serviço pago em nuvem
- Custo qualitativo: variável por volume/chamada, exige teto expresso de
  Marcelo e cotação — fora do orçamento incremental R$ 0 vigente.
- Precisão: tende a ser boa em texto formal; em pt-BR conversacional sem caixa
  continua incerta sem benchmark com corpus sintético próprio.
- LGPD: pior opção — dado pessoal sai para terceiro (operador/suboperador,
  contrato/DPA, possível transferência internacional, retenção do provedor).
  Exige análise jurídica e base legal antes de qualquer piloto com dado real.

### D. LLM como extrator de entidades
- Custo qualitativo: por token, variável; latência maior; saída não
  determinística e sujeita a prompt injection do próprio texto analisado.
- LGPD: mesmo problema da opção C (dado sai), agravado por retenção/treino do
  provedor a verificar contratualmente.
- Não recomendado como barreira primária de redação.

### E. Híbrido em shadow (heurística primária + NER local só medindo)
- Heurística continua decidindo; NER local roda em shadow sobre corpus
  **sintético** para medir falso-positivo/falso-negativo contra a heurística,
  sem enforce e sem dado real.
- Gates sugeridos para qualquer promoção futura (referência OP-006):
  recall ≥ 99%, vazamento ≤ 1%, falso-positivo ≤ 2/100, medidos no shadow;
  promoção só com decisão de Marcelo, teto de custo/infra e G4/NYX no SHA exato.

## Recomendação

1. **Manter a opção A agora** — é a decisão vigente (heurística R$ 0) e o
   residual está declarado e coberto por manutenção auditável.
2. **Não contratar C nem D** neste ciclo: custo variável sem teto e saída de
   dado pessoal sem análise jurídica contrariam R$ 0 e o risco LGPD.
3. Se Marcelo quiser avançar, autorizar apenas o **spike E** (NER local,
   sintético, shadow, sem enforce), com análise jurídica da licença do modelo
   (Gaia/guardrails) antes de baixar qualquer artefato. Resultado do spike volta
   em card de decisão com FP/FN medidos — não com estimativa.

## MOD-04

- Gaia 77/guardrails: recognizer ADDRESS/referência na fonte, análise jurídica
  de licença de modelo NER e decisão custo/precisão seguem com Gaia/Marcelo.
- Nenhuma opção acima está autorizada por este documento; ele só avalia.
- Ressalva aberta até G4/NYX no SHA exato desta entrega.
