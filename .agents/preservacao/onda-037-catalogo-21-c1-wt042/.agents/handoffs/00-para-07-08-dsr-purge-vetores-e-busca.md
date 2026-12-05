# Handoff — Gap LGPD: expurgo DSR não cobre stores vetoriais/busca

De: Agente 00 (orquestração B360-MISSAO-BIRTH-FORGE-001)
Para: Squad 07 (Íris) / Squad 08 (Dora) + Squad 10 (dados)
Onda: BIRTH FORGE (pesquisa, modo LEITURA)
Status: ABERTO — potencial descumprimento art. 18 LGPD
Prioridade: P0 — eliminação incompleta de dados pessoais
Data: 2026-12-04

## Problema

O fluxo de eliminação de titular (`dataSubjectErasure.service.ts` /
`lgpdService.eraseContact`, acionado pelo canal DSR público já implementado)
cobre Postgres e Redis/MinIO, mas **não expurga** dados pessoais replicados em:

- **pgvector** (embeddings/metadados com PII em `AgentMemoryRecord` e knowledge)
- **Qdrant** (vetores de conhecimento/RAG — 1 consumidor real identificado)
- **Meilisearch** (índice de busca — contatos/empresas indexados)

Se PII entra nesses stores via indexação/embedding, o titular que exerce
direito de eliminação continua com dados pessoais retidos fora do alcance do
expurgo — violação do art. 18 c/c art. 6º LGPD.

## Evidência

- Relatórios `.agents/birth-forge/reports/BF-O05-S05.md` (IDs 73–74 pgvector/
  ParadeDB), `BF-O07-S04.md` (síntese billing/dados), `O07-CONSOLIDADO.md`
  (mapa de riscos).
- `O01-CONSOLIDADO.md` já apontava gap de inventário de dados nos stores
  não-Postgres.

## Recomendação

1. Íris/Dora: inventariar quais campos PII são efetivamente indexados em
   Meilisearch/Qdrant/pgvector (pode haver apenas IDs opacos — verificar).
2. Se houver PII: estender `dataSubjectErasure` com hooks de expurgo por
   store (delete by tenant+subject nos 3 sistemas) + testes de integração.
3. Se for só ID opaco: documentar a decisão e o procedimento de cascade.
4. Considerar candidato OpenMeter/alternativas não resolve — é débito interno.

## Observação

Bug relacionado já encaminhado: nenhum backup automatizado (handoff
`00-para-90-93-staging-rehearsal-stub-e-backup.md`).
