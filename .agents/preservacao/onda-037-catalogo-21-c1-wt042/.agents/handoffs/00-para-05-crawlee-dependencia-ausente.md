# Handoff — Dependência `crawlee` importada mas ausente de package.json

De: Agente 00 (orquestração B360-MISSAO-BIRTH-FORGE-001)
Para: Squad 05 (prospecção/web scraping — ownership provável do arquivo)
Onda: BIRTH FORGE (pesquisa, modo LEITURA)
Status: ABERTO
Prioridade: P1 — código importado de pacote não declarado = build/deploy quebrável
Data: 2026-12-04

## Problema

`crawlee` é importado em `src/features/prospecting/crawlee/crawler.ts` mas
**não está declarado em `package.json`** (nem como dep nem devDep). Em runtime,
o módulo resolve apenas se `crawlee` estiver presente transitivamente ou em
ambiente com instalação manual — comportamento frágil e não reproduzível.

## Evidência

- Relatório `.agents/birth-forge/reports/BF-O02-S06.md` (IDs 15 Firecrawl /
  16 Mem0) — achado lateral reportado pelo pesquisador.
- Verificação do Agente 00: grep por `crawlee` em `package.json` não retorna
  declaração; import existe em `src/features/prospecting/crawlee/crawler.ts`.

## Impacto

- `npm ci` em CI/deploy pode falhar ou o módulo falhar em runtime
  (`ERR_MODULE_NOT_FOUND`) dependendo de hoisting.
- Contradiz política de dependências declaradas do repositório.

## Recomendação

1. Confirmar se `crawler.ts` é código ativo ou dormente (sem consumidor).
2. Se ativo: adicionar `crawlee` em versão pinada (verificar versão compatível
   e licença Apache-2.0 — já pesquisada no slot BF-O02-S06) OU substituir o
   import por stack própria (Crawlee é a lib do Apify; alternativa já existente
   no projeto conforme O01).
3. Se dormente: remover ou isolar atrás de feature flag documentada.
4. Adicionar verificação de deps órfãs (knip) ao gate se ainda não coberto.

## Relação com BIRTH FORGE

Candidato Firecrawl (ID 15) foi classificado MONITORAR/P4 por V-LIC (AGPL em
SaaS multi-tenant); Crawl4AI (ID 14) é REDUNDANTE com Crawlee segundo síntese
BF-O07-S02. A decisão sobre `crawler.ts` independe de F1–F5 — é correção de
defeito preexistente.
