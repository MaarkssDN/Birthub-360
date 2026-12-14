Auditor (Agente 09): Silas
Natureza: RECONCILIAÇÃO DOCUMENTAL pós-merge (não é parecer de SHA; não aprova nem reprova nada, nem autoriza reversão)
Pedido: 00 (Astra), por ordem do Marcelo — "recuperar pareceres originais, comparar conteúdo auditado × integrado, identificar ressalvas remanescentes, registrar divergências de governança, propor demandas corretivas e atualizar checklists com evidências"
Data da verificação: 2026-12-12 · `main` verificada: adab06b07 · Reversão: NÃO proposta (exige avaliação de impacto e nova deliberação do Marcelo)

## 1. Resumo executivo
| PR | Integrado em (UTC) | Head mesclado | "G4 do Silas" citado na descrição | Parecer localizado em `.agents/reviews/`? | CI do head mesclado |
|---|---|---|---|---|---|
| #769 DataTable/Contatos (Célia 33) | 12-12 03:51:59 | aed1265f | APROVADO COM RESSALVAS (HEAD local d0146f5f) | **NÃO** | 23 success, 3 skipped, 0 falhas (inclui Visual Regression e application gate) |
| #788 Ollama no enxame (Orion 70) | 12-12 04:41:37 | 9fe95933 | APROVADO COM RESSALVAS R1–R4 (conteúdo lido, "não um SHA") | **NÃO** | 22 success, 3 skipped, 0 falhas |
| #759 PII BR (Íris 07) | 12-12 14:23:23 | d90b8b0e | APROVADO COM RESSALVAS R1–R5 + 2 deltas (855171be, a0e534db, 8aa5d99b) | **NÃO** | 22 success, 3 skipped, 0 falhas |
| #785 Semgrep PR-C (Vito 99) | 12-12 15:50:37 | fef99a92 | APROVADO COM RESSALVAS R1–R4 + 2 deltas (d98b52b2, cde3c6c3) | **NÃO** | 20 success, 4 skipped, 0 falhas (Semgrep SAST success) |

**Busca de pareceres:** `git grep` por número do PR, SHAs citados (publicados e locais) e nomes de branch/tema em `.agents/reviews`, `docs/orchestration`, `.agents/runs` e `preparacao/` na `main`: **0 arquivos de parecer** para os 4 PRs (as ocorrências encontradas são pareceres antigos de outros assuntos). Também não há pasta `preparacao/` no repositório. Nenhum comentário humano nos 4 PRs. **Parecer não localizado = pendência documental (§ do 00).** Eu, nesta sessão, não emiti pareceres sobre esses PRs; os "G4" citados não estão acessíveis a mim por nenhum canal rastreável do repositório.

## 2. Comparação conteúdo auditado × integrado
O que dá para comparar com evidência é a **descrição dos PRs × diff integrado**; o "conteúdo auditado" em si (clone local, sem git) não é recuperável.
- **Identidade de commit:** as mensagens de commit dizem "G4 … no HEAD local d0146f5f / 855171be / …"; os commits **publicados** têm outros SHAs (publicação por conector/Contents API reescreve commits). A conferência alegada é por **blob** ("blobs conferidos idênticos") — não posso reproduzi-la sem os blobs locais. Divergência registrada: **a aprovação de §40 é "para a revisão exata"; aqui o SHA auditado ≠ SHA integrado**, e #788 declara textualmente "R4: parecer cobre o conteúdo lido, não um SHA".
- **#785:** descrição: "4 arquivos, +76/−12" no commit inicial; integrado: 4 arquivos, **+88/−11** (deltas posteriores `ee42a526` +5 k6, `58fcc67a` merge-base) — coerente com os deltas citados. Divergência declarada na própria descrição: o `security-semgrep.yml` remoto manteve o BOM UTF-8 (editado pela interface web); conteúdo funcional idêntico.
- **#769:** descrição: "15 arquivos, +731/−30"; integrado: **18 arquivos** (inclui 3 arquivos de teste dos deltas posteriores: `DataTable.test.ts`, `ContactController.test.ts`, `crm-repositories-n-plus-one.test.ts`); coerente com os 8 commits.
- **#759:** 2 arquivos novos (`pii-recognizers-br.ts` 352 linhas e teste 174) — descrição inicial dizia 334/86 linhas (+420) e os deltas ampliaram; coerente.
- **#788:** 2 arquivos (`fallback.util.ts` +22/−2; teste +36): exatamente "só o candidato Ollama + mensagem" (diff lido por mim).

## 3. Ressalvas remanescentes — status verificado hoje
**#785 (Semgrep PR-C)**
- R3 (primeiro push de branch defasada cai no merge-base): comportamento aceito; o workflow da `main` usa `before` no push e `merge-base HEAD origin/main` em PR/dispatch (lido). Sem ação.
- **R4 (required check é ação humana): AINDA ABERTA e agravada** — `gh api branches/main/protection` responde **404 "Branch not protected"**: a `main` **não tem proteção de branch**, então nenhum check (Semgrep, gate de aplicação, Trivy) bloqueia merge por si; a regra "CI verde + parecer + ordem do Marcelo" é só procedimental. DECISÃO HUMANA (configuração do repositório).
- Plano `docs/security/SEMGREP_PRC_PLANO_CORRECAO.md` com prazos de 7–90 dias **a contar do merge (12-12)**: primeiro vencimento ≈ 12-19; revisão mensal. Sem demanda/ficha em `docs/orchestration/demands/` que acompanhe — pendência.
- `.semgrepignore` afeta **todas** as invocações (inclusive `p/*`, `p/secrets`) para 2 arquivos de carga de voz; aceito por Nilo/Vito no texto do arquivo (gitleaks cobre segredo).
**#788 (Ollama)**
- R1 (externo continua primário): confirmado no diff (candidato local é o **último**; sem `OLLAMA_BASE_URL` o comportamento não muda). R2 (env sem allowlist de host): **aberta**; `OLLAMA_BASE_URL` é lida direto de `process.env` em 3 lugares (`fallback.util.ts`, `aiProviderRouter.service.ts`, `ollamaEndpoint.ts`), sem validação central em `env.ts`. R3 (modelo 1,5B): operacional. R4 (parecer sem SHA): ver §4. Teste do módulo: 3/3 passam na `main`.
**#759 (PII BR)** — verificado por mim com sonda na `main` (Node 24, dados sintéticos)
- **R1 FECHADA:** dois tokens Base64 iguais do mesmo CPF → ambos viram `[BR_CPF]` (não vaza o segundo). Gatilho "nome completo … cliente" reposto (`Nome completo do cliente: [PERSON]`). UUID interno preservado. Fail-closed (`prepareForExternalProvider`) lido.
- **R2 ABERTA (código morto confirmado):** `grep` em `src/` (fora de testes): **nenhum chamador**; integração com `pii.guard.ts` é lote separado **sem demanda registrada**.
- **R3 ABERTA (reproduzida):** `01310-100` e `ABC1D23` sem contexto → `[BR_CEP]`/`[BR_PLATE]` (sobre-redação de códigos internos). R4 (ADDRESS 110 caracteres): não reverificado. R5 (gates não executados pelo auditor): CI do head mesclado verde.
**#769 (DataTable)**
- R1 (perde virtualização): aceita para 20 linhas/página; ver antes de estender a Empresas. **R2 (collation/PII cifrada): parcialmente fechada por evidência** — `ENCRYPTED_MODEL_FIELDS.Contact = [email, phone, whatsapp]` (teste `piiFields.unit.test.ts:44`): **`name`, `seniority` e `createdAt` não são cifrados**, logo a ordenação por `name` não é sobre texto cifrado. Resta só a **collation do Postgres** (acentos/caixa), **NÃO verificável sem banco** — fica para ensaio. O handoff citado `preparacao/HANDOFF-table-contatos-ressalvas.md` **não existe no repositório** (pendência documental). R3 (regressão visual/a11y): CI do head com `Visual Regression` e `Visual Regression Gate` success. R4: v8 exata; upgrade é lote próprio.
- Contrato: allowlist `sort ∈ [name, seniority, createdAt]`/`dir ∈ [asc, desc]` com desempate por `id`; OpenAPI documenta os parâmetros; `package.json` pin exato `8.21.3`; lockfile só `react-table`+`table-core`.

## 4. Divergências de governança (fatos, sem juízo de intenção)
1. **Vocabulário/forma do parecer.** "APROVADO COM RESSALVAS" não é decisão do §40 (`APROVADO`/`REPROVADO`/`BLOQUEADO`) e nenhum dos 4 tem arquivo em `.agents/reviews/` seguindo `PARECER_REVIEW.md` (SHA, hashes, comandos, achados). O `enforce-governance.yml` não exige parecer (passo "Verificar Parecer do Agente 09" é `echo`, ver meu parecer do #733) — por isso nada barrou.
2. **SHA auditado ≠ SHA integrado** (local × publicado) nos 4 PRs; #788 admite que o parecer cobre "conteúdo lido, não um SHA".
3. **Merges durante a PAUSA GERAL.** A pausa foi ordenada às 03:59Z de 12-12 e encerrada às 17:16Z. Integrados **depois** do início da pausa: **#788 (04:41Z), #759 (14:23Z), #785 (15:50Z)**; #769 (03:51Z) foi poucos minutos antes. O autor do merge aparece como a conta do proprietário do repositório (`MaarkssDN`) — **não consigo distinguir se foi o Marcelo ou um agente operando com a mesma credencial**; "dispensa de regra exige evidência de ordem expressa": **evidência de ordem expressa para esses merges NÃO LOCALIZADA no repositório** (pode existir no chat do 00/Marcelo).
4. **Propriedade (`verify:ownership` contra a base de cada PR):** **#769** altera `package.json` e `package-lock.json` — exigem "aprovação explícita do Agente 00" (AGENTS §15) e **0 handoffs**/registro de aprovação no repositório (WARN); a ficha `DEM-20261211-EXCECOES-FREEZE` (PR #772) afirma, para o #754, que `package.json` exige aprovação do 00 "não concedida" — **tratamento desigual não explicado**. **#785** altera `.github/workflows/security-semgrep.yml` (dono 94 Tess) via interface web por agente 99, sem handoff; (o verificador aponta "Agente 08" para esse caminho, quirk já registrado em parecer anterior). #788 e #759: OK. A exceção E2/Blueprint 45 cobre #769 como programa, mas **não** registra a exceção de propriedade por arquivo.
5. **Rastreabilidade quebrada:** handoff `preparacao/HANDOFF-table-contatos-ressalvas.md` (#769) e os "G4"/deltas (#759 `a0e534db`/`8aa5d99b`, #785 `d98b52b2`/`cde3c6c3`) citados nas descrições não existem no repositório.
6. **Regra de publicação** "verde + autorizado pelo Silas = publica sem perguntar" (2026-12-11) é citada nas 4 descrições; a autorização depende de pareceres que não estão versionados.

## 5. Demandas corretivas propostas (para o 00 registrar; não criei fichas)
- **C-1 (documental, 09 + 00):** reconstituir pareceres retroativos formais, **por SHA integrado**, para #769/#788/#759/#785 — via nova auditoria do conteúdo hoje na `main` (posso executar; é o que fecha a lacuna), marcando explicitamente "retroativo" e sem substituir o "G4" original, que continua não localizado.
- **C-2 (governança, 00 + 94):** tornar bloqueante o passo "Verificar Parecer do Agente 09" do `enforce-governance.yml` (hoje `echo`), com regra sobre pareceres históricos/herdados — **DECISÃO HUMANA** sobre exigir ou não.
- **C-3 (DECISÃO HUMANA, Marcelo):** habilitar **proteção de branch na `main`** com required checks (Semgrep SAST, application gate, Trivy…) — fecha o R4 do #785 e impede merge com CI vermelho.
- **C-4 (00):** registrar a aprovação (ou a falta) do 00 para `package.json`/lockfile do #769 e uniformizar com o #754; registrar as exceções de propriedade por arquivo (#769 `contacts/**`, `package*`; #785 workflow).
- **C-5 (07/Íris + 99):** demanda de integração do módulo PII BR (R2) e calibração de CEP/placa (R3); sem isso o módulo é código morto.
- **C-6 (70/Orion + 96/98):** validação/allowlist central de `OLLAMA_BASE_URL` em `env.ts` (R2 do #788).
- **C-7 (99/Vito):** ficha de acompanhamento dos prazos do plano Semgrep PR-C (primeiro vencimento ≈ 12-19).
- **C-8 (33/Célia + 41/Cadu):** ensaio de collation do Postgres para a ordenação por `name` em banco real; versionar o handoff `HANDOFF-table-contatos-ressalvas.md` em `.agents/handoffs/`.
- **C-9 (00):** esclarecer, com o Marcelo, a autoria e a ordem dos merges ocorridos durante a pausa (#788, #759, #785).

## 6. Checklist com evidência (atualizado)
- [x] Pareceres originais procurados nos 4 PRs — **não localizados** (evidência: `git grep` em `main` §1)
- [x] Conteúdo integrado lido/verificado — #788 diff + teste 3/3; #759 sonda; #769 diff de contrato/lock/OpenAPI; #785 workflow/ignore/plano
- [x] CI dos heads mesclados — 0 falhas nos 4
- [x] `verify:ownership` por PR — #769 (2 WARN package*), #785 (1 WARN workflow), #788/#759 OK
- [x] Ressalvas remanescentes — #785 R4; #788 R2; #759 R2/R3; #769 R2 (collation)
- [ ] Parecer APROVADO por SHA integrado — **pendente (C-1)**
- [ ] Evidência de ordem expressa para merges na pausa — **pendente (C-9)**
- [ ] Aprovação do 00 para `package*` do #769 — **pendente (C-4)**
- [ ] Reversão — **não proposta**; qualquer decisão: avaliação de impacto + deliberação do Marcelo

## Decisão
**Sem decisão de aprovação** (não é parecer de SHA). Resultado da reconciliação: **4 PRs integrados sem parecer formal localizável** (pendência documental registrada), conteúdo integrado compatível com as descrições, CI verde nos heads, ressalvas remanescentes e divergências de governança listadas acima. Não executei integration/e2e/build; nada foi revertido nem alterado fora de `.agents/reviews/`.
