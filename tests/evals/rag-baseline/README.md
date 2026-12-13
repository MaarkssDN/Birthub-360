# Linha de base RAG — corpus sintético + interfaces versionadas (79 Mina)

Desenho: `preparacao/79-ragas-linha-base-rag.md` (Blueprint 45). Esta pasta é a
primeira entrega executável: corpus 100% sintético, dataset com gabarito,
interfaces versionadas e métricas determinísticas sem juiz.

## Contrato (não quebrar sem bump)

- `interfaces.ts` — schema `1.0.0`, dataset `2026-12-13.1`. Mudança
  incompatível de schema/gabarito exige bump de versão + entrada no changelog
  abaixo; rodada antiga não é comparável com gabarito novo.
- `dataset.json` — documentos e perguntas (fato direto, tabela, síntese,
  sem-resposta) com documento-gabarito e trechos literais.
- `corpus/` — documentos sintéticos fictícios (md, csv, txt, json, html),
  incluindo distrator semântico de devolução de embalagens.
- `metrics.ts` — Hit@k, Recall@k, MRR, precisão de contexto e taxa de falha
  de ingestão. São a linha oficial antes/depois do Docling.
- Métricas de juiz (Ragas, juiz local) são report-only e só entram com
  calibração juiz×humano registrada; juiz fraco = NÃO CONFIÁVEL, nunca API paga.
- Promptfoo segue trilha própria (10 runs report-only, red-team depois);
  a dependência pinada entra via §15 no despacho da Onda 1.

## Regras

- Nenhum dado real/de tenant neste corpus, nunca. Revisão disso é item de PR.
- Rodada registra: versão do dataset, SHA do código, modelo gerador local e
  juiz (se houver). Sem isso, o número não é citável.

## Changelog do dataset

- `2026-12-13.1` — corpus inicial (6 documentos, 7 perguntas).

## Rodada de referência executada (lexical, 2026-12-13)

Runner `runner.ts`: chunking real de conhecimento + TF-IDF lexical local,
sem gerador e sem juiz. Dataset `2026-12-13.1`, 6 perguntas pontuadas:
Hit@1/Hit@4/Hit@8/Recall@8/MRR = 1,0; precisão de contexto = 0,567;
falha de ingestão = 0. Corpus pequeno por desenho — número perfeito aqui
prova o encanamento, não qualidade de produção. A rodada pgvector/embeddings
+ juiz local (Ragas) é série separada e deve declarar o método ao comparar.
