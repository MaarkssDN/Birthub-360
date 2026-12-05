# ONDA-025 (HOMOLOGAÇÃO) — Exceções da Fase P2 e Pré-requisitos · Agente 00 · 2026-11-30

Missão AGENTE-00-P2, tarefa T06. **A ONDA-025 NÃO foi aberta** — registro preparatório, aguardando ordem humana.

## 1. Lista de exceções / pendências herdadas da Fase P2

| # | Item | Estado | Dono da resolução |
|---|---|---|---|
| E-01 | ONDA-021-P2: entregável verificado (237/237 testes, tsc/biome limpos) **sem commit** — worktree index-only frágil | RISCO DE PERDA | Handoff `00-para-executor-021-transplantacao.md` → executor → parecer 09 |
| E-02 | ONDA-020-P2: suíte `test:security` 40/40 em `213562c95b`, mas a candidata `ae395c348e` NÃO contém o mecanismo | Regressão dormente se publicada a candidata sem a suíte | Deliberação 036 por ref + parecer 09 + PR de evidência |
| E-03 | ONDA-018 ≡ ONDA-003: tree-idênticas (`290409559b…`); publicação única basta | Equivalência registrada na Tabela Única | Publicação via 036 após parecer 09 |
| E-04 | ONDA-022-P2 `4cd9304c04`: inclui port cross-ownership de `businessWindow` (cadência WhatsApp, dono 17/44) e novo teste de scheduler Prisma | Concluída com ciência registrada; homologação deve confirmar que o port é aceitável | Homologação 025 + ciência dos donos |
| E-05 | ONDA-024-P2: parecer APROVADO COM RESSALVAS sobre `ae395c348e`; fix PEND-171 (drift monitor) sem commit | Parcial | Handoff `00-para-executor-pend171-drift-monitor.md` |
| E-06 | ONDA-023-P2 `9d35263967`: Stryker dealClosure 70.77→90.77%, bug real corrigido em teste | Concluída; aguarda parecer | Parecer 09 (handoff T03) |
| E-07 | ONDA-019/AOC: fora do escopo desde 30/11 (`48-RETIRADA-ESCOPO-AOC-20261130.md`); possível perda de conteúdo `wave/p0-*` após merge humano no AOC | Fora de escopo desta fase — não contar na homologação P2 | Deliberação humana separada (projeto AOC) |
| E-08 | Blind spot de testes: 94/94 testes verdes mascaravam código ausente (paridade worker-registry) — corrigido na 021, mas o padrão de teste-de-forma-sem-conteúdo pode existir em outras frentes | Conhecido | Recomendar varredura análoga na homologação |
| E-09 | Worktrees/ambiente: 15 locks, index-only, sparse, node_modules corrompidos, ~160 worktrees | Diagnóstico entregue (T05) | Aguardando aprovação do plano de reparo |
| E-10 | Dependências da 021 registradas: entrypoints `worker.ts`/`worker-extracoes.ts`/`src/bootstrap/workers.ts` compartilhados; pendências de replay de fila/inventário Redis/CNPJ/eventos `fallback-event-%` exigem autorização e ambiente real | Declaradas, não executadas | Autorização humana futura |

## 2. Pré-requisitos para ABRIR a ONDA-025 (todos obrigatórios)

1. **021 transplantada e commitada** — novo SHA em `onda-021/p2-integracoes-transplante` + parecer 09.
2. **PEND-171 commitado** — SHA do fix de drift monitor + parecer 09.
3. **Pareceres 09 emitidos** para `0856385a34` (018≡003), `213562c95b` (020), `4cd9304c04` (022), `9d35263967` (023), e o SHA final da 021.
4. **Tabela Única de Refs (036) deliberada** — ordem de publicação, Gitleaks limpo, análise de PII e **autorização individual por ref**.
5. **Plano de reparo do .git aprovado** (T05) — ao menos os locks stale removidos e worktrees obsoletas saneadas, para a homologação não rodar sobre ambiente corrompido.
6. **Ordem humana explícita** para abrir a 025 — este documento é preparatório, não autorização.
7. **Pareceres do 09 nos SHAs COMMITADOS da 021 e do PEND-171** — acrescentado em 30/11 por ordem do orquestrador humano (registro: Agente 00, .agents/runs/20261130-agente00-pendencias-revisao-prompts.md). Reafirmado: a ONDA-025 NÃO se abre sem ordem humana; exceções E-01..E-10 mantidas.

## 3. O que a homologação deverá cobrir (insumo para quando abrir)

- Suíte E2E real das jornadas tocadas pelas ondas 018–024 (não apenas testes unitários).
- Verificação do port `businessWindow` em ambiente com cadência WhatsApp real.
- Varredura do padrão "teste de forma sem conteúdo" (E-08) nas frentes homologadas.
- Confirmação de que nenhuma ref publicada regride mecanismo já presente (caso 020×candidata).
- Inventário de segredos/PII nas diffs publicadas (gate da 036).

## 4. Manutenção Formal de Bloqueio — 2026-12-01 (Ordem Humana, Item 10)

- **STATUS DA ONDA-025:** **BLOQUEADA (NÃO ABERTA)** até o atendimento integral de todas as pré-condições obrigatórias da Seção 2:
  1. Emissão de parecer `APROVADO` do Agente 09 (Silas) sobre os SHAs resultantes do saneamento Gitleaks da ONDA-036 (`.agents/handoffs/00-para-09-auditoria-onda036-saneamento-gitleaks-20261201.md`), incluindo confirmação de `tsc`/testes em `3ef5d1313f` (PEND-171);
  2. Deliberação humana da Tabela Única de Refs (ONDA-036) com autorização individual de publicação (mantendo `onda-003/ci-format-cont-20261129` @ `32a3b99ff7` retida até parecer válido);
  3. Aprovação e execução do plano de reparo do ambiente Git/worktrees (disco `D:` ~98%, ~160 worktrees, timeout de workers Vitest);
  4. Resolução ou deliberação formal das pendências residuais P0/P1 da ONDA-045 (`.agents/runs/20261201-onda-045-pendencias-residuais.md`) e desbloqueio das pré-condições da ONDA-007;
  5. **Ordem humana explícita** para abertura da ONDA-025.
- **NO-GO global permanece vigente.**
