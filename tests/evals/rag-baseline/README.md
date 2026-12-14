# Linha de base RAG — corpus sintético + interfaces versionadas (79 Mina)

Desenho: `preparacao/79-ragas-linha-base-rag.md` (Blueprint 45). Esta pasta é a
primeira entrega executável: corpus 100% sintético, dataset com gabarito,
interfaces versionadas e métricas determinísticas sem juiz.

## Contrato (não quebrar sem bump)

- `interfaces.ts` — schema `1.0.0`, dataset `2026-12-13.3`. Mudança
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

- `2026-12-13.2` — corpus crescido (10 documentos, 12 perguntas, 2 distratores)
  e limiares de aceite declarados antes de comparar candidatos
  (`BASELINE_ACCEPTANCE` em `interfaces.ts`: Hit@4 ≥ 0,9; Recall@8 ≥ 0,9;
  MRR ≥ 0,8; precisão de contexto ≥ 0,4; falha de ingestão = 0) — ressalvas
  R1/R2 do G4 do Silas. Casos reais anonimizados só com base legal própria;
  até lá, crescimento é sintético.

Rodada dataset `2026-12-13.2` (10 perguntas pontuadas): Hit@1/Hit@4/Hit@8/
Recall@8/MRR = 1,0; precisão de contexto = 0,442; falha de ingestão = 0 —
acima de todos os limiares declarados, com a mesma ressalva de corpus pequeno.

- `2026-12-13.3` — B2-04: corpus ampliado (16 documentos, 20 perguntas,
  3 distratores; fato-direto 10, tabela 3, síntese 4, sem-resposta 3;
  formatos md/txt/csv/json/html). Rodada lexical (17 pontuadas):
  Hit@1 0,941; Hit@4/Hit@8/Recall@8 = 1,0; MRR 0,971; precisão de
  contexto 0,286; fundamentação 1,0; contaminação 0,134; falha de
  ingestão 0. **Aceite REPROVA só em precisão de contexto (0,286 < 0,4)** —
  limiar declarado não foi alterado pós-resultado; com mais documentos,
  o top-8 lexical traz mais contexto não-gabarito. Cobre: regressão de
  encanamento/recuperação lexical em corpus sintético variado. NÃO cobre:
  representatividade real, qualidade de produção, embeddings/pgvector,
  geração nem juiz — ressalva de corpus sintético segue aberta.

## Relatório e limiares declarados

O `BaselineReport` (report.ts) carrega método, versão do conjunto, SHA do
código, métricas, fundamentação média, abstenção, quebra por tipo,
contaminação por distrator e a ressalva de corpus pequeno — o número nunca
viaja sem a ressalva. Limiares de aceite declarados antes da comparação
(`BASELINE_ACCEPTANCE` em interfaces.ts): Hit@4 ≥ 0,9; Recall@8 ≥ 0,9;
MRR ≥ 0,8; precisão de contexto ≥ 0,4; falha de ingestão = 0; contaminação
por distrator ≤ 0,3. Na comparação, qualquer regressão — métrica, tipo,
fundamentação, abstenção ou contaminação subindo — veta "candidato melhor",
mesmo com melhora em outra frente. Séries de métodos diferentes (lexical ×
pgvector/Ragas) nunca se misturam: o método vai declarado no relatório.
