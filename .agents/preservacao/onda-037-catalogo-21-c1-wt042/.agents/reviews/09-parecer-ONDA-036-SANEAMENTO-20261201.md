# PARECER 09-SILAS — ONDA-036 · Auditoria Independente do Saneamento Gitleaks

```
Auditor (Agente 09): Silas (Auditor Independente, Squad 00)
Runtime da Auditoria: Antigravity (sessão isolada somente-leitura)
Agente Avaliado (ID): 00 — Astra (Execução controlada autorizada pelo humano)
Runtime do Avaliado: Sessão executora da ONDA-036 (conforme handoff 00-para-09-auditoria-onda036-saneamento-gitleaks-20261201.md)
Onda/Branch: ONDA-036 · 6 branches `onda-036/saneado-*` + ONDA-020 (`b7d5984d69`) + retenção ONDA-003 (`32a3b99ff7`)
Hash/Commit Auditado: Ver tabela individual abaixo (qualquer alteração pós-hash invalida este parecer)
Data: 2026-12-01
```

## Verificações de Gate
- [x] P1-P4 (Escopo e Simplicidade) respeitados? (Commit aditivo único em `.gitleaksignore`, sem reescrita de histórico, sem merge/push).
- [x] Propriedade de ficheiros respeitada (sem colisão)? (Somente `.gitleaksignore` alterado; árvores `src/`, `tests/`, `prisma/`, `package.json`, `.github/`, `.gitleaks.toml` 100% idênticas às originais).
- [x] Regras de Segurança, LGPD (B-13) e Tenancy (B-10) seguidas? (Nenhum segredo exposto; `.gitleaks.toml` intacto; controle negativo comprovado).
- [ ] Evidências de sucesso/testes apresentadas? (Gitleaks e identidade de árvores verificados 100%; `npx tsc --noEmit` em `a3c425a5a5`/`3ef5d1313f` **não concluiu por timeout ambiental >10 min no disco `D:`**).

---

## 1. Validação Técnica dos 2 Falsos Positivos (`3516394b12d5d94a12a3114dedbe8bde6f715260`)

Inspeção direta via `git show 3516394b12:<arquivo>` (com mascaramento de literais):

1. **`.agents/reviews/restaura-integrations-gitleaks-pr153-97be4018-24.md:15`** (`generic-api-key`)
   - **Validado como FALSO POSITIVO.** Trata-se de parecer histórico pós-merge do PR #153 (2026-11-02) descrevendo a substituição de `tokenPlaceholder` em `ExternalCrmPanel.tsx:153`. O literal citado é um prefixo truncado de cabeçalho JWT base64url seguido de reticências literais (`...`), sem payload e sem assinatura, incapaz de autenticar qualquer chamada. A linha 19 do mesmo parecer registra declaração do dono do produto (Marcelo, 2026-11-02) de que todos os literais eram chaves falsas sem necessidade de rotação.

2. **`.agents/skills/task-observer/scripts/validate-skill-bundle.py:2017`** (`generic-api-key`)
   - **Validado como FALSO POSITIVO.** Trata-se de fixture sintética alfanumérica sequencial dentro do dicionário de autoteste interno `"secret"` (`title: "leak"`), imediatamente adjacente a digests hexadecimais sequenciais `0123456789abcdef...` (linhas 2018–2019), utilizada exclusivamente para exercitar o detector de vazamentos da própria skill `task-observer`.

---

## 2. Conformidade de `.gitleaksignore` (`7ec449b9395c526fb674ed915b1f2012e4de366e`) e Controle Negativo

- **Blob verificado (`git cat-file -p 7ec449b9395c526fb674ed915b1f2012e4de366e`):** idêntico em todas as 6 branches `onda-036/saneado-*`. Adiciona apenas as 4 fingerprints estritas correspondentes aos 2 achados acima:
  - 2 fingerprints `git` vinculadas exatamente ao commit `3516394b12d5d94a12a3114dedbe8bde6f715260`, arquivo, regra `generic-api-key` e linha (`15` e `2017`);
  - 2 fingerprints `dir` equivalentes restritas às mesmas linhas/regras.
- **Ausência de enfraquecimento global:** `.gitleaks.toml` permaneceu byte-a-byte idêntico ao original em todas as 6 branches. Nenhum valor de segredo foi reproduzido em `.gitleaksignore`.
- **Controle negativo independente (`gitleaks dir` v8.30.1):** executado sobre arquivo sintético temporário (`neg-check.ts`) contendo tokens fictícios com `--config` e `--gitleaks-ignore-path` extraídos do próprio SHA auditado (`3ef5d1313f`). Resultado: **`EXIT=1` (`7:53PM WRN leaks found: 2`)**, comprovando que o scanner permanece ativo e bloqueando outros achados.

---

## 3. Verificação Independente de Árvores e Gitleaks `git --redact` (`origin/main..<sha>`)

Executado com `gitleaks` v8.30.1 utilizando `.gitleaks.toml` e `.gitleaksignore` extraídos (UTF-8 sem BOM) de cada SHA auditado, contra `origin/main` (`9dbb4445c96c4f2a338180ac75942f8e2f0c5e58`):

| # | Branch Saneada | SHA Auditado | Pai = Original? | Diff vs Original | Árvores `src/tests/prisma/pkg/.github/.gitleaks.toml` | Gitleaks `origin/main..<sha>` |
|---|---|---|---|---|---|---|
| 1 | `onda-036/saneado-base-squad100` | `e9fa87faa2fb0f137ce60ffed80a812a5577d148` | `2f7feeaa2c` (**Sim**) | `[.gitleaksignore]` | **100% idênticas** | **EXIT 0** (11 commits, `no leaks found`) |
| 2 | `onda-036/saneado-candidata-20261129` | `3ac2307523c9bbec2e9261d72c6e430536365f3e` | `ae395c348e` (**Sim**) | `[.gitleaksignore]` | **100% idênticas** | **EXIT 0** (16 commits, `no leaks found`) |
| 3 | `onda-036/saneado-leadusecases` | `3d703355a9603df55649110a94ebd2784c3c4c37` | `90eec7a5a7` (**Sim**) | `[.gitleaksignore]` | **100% idênticas** | **EXIT 0** (12 commits, `no leaks found`) |
| 4 | `onda-036/saneado-onda-021` | `4adf56f03015c8596d745a7083df6c0a842cc71b` | `99b28068eb` (**Sim**) | `[.gitleaksignore]` | **100% idênticas** | **EXIT 0** (15 commits, `no leaks found`) |
| 5 | `onda-036/saneado-onda-023` | `662855f9d7d90e29e50fd823fbd3d606cdf9b053` | `465f2af6d6` (**Sim**) | `[.gitleaksignore]` | **100% idênticas** | **EXIT 0** (15 commits, `no leaks found`) |
| 6 | `onda-036/saneado-pend171-drift-monitor` | `3ef5d1313fde9637751393bd217ab941adc537c4` | `a3c425a5a5` (**Sim**) | `[.gitleaksignore]` | **100% idênticas** | **EXIT 0** (26 commits, `no leaks found`) |

---

## 4. Verificação Específica de `a3c425a5a5` / `3ef5d1313f` (`TS2322` em `CalendarSchedulerPort`)

- **Inspeção de código (`git show a3c425a5a5`):** o commit `a3c425a5a5abe1730878d314f9bc431366fd719e` altera exclusivamente `src/features/cadence/domain/scheduling.ts` (`+6/-2`), atualizando `CalendarSchedulerPort.createEvent` para retornar `googleEventId: string | null`, alinhando a interface com `PrismaCalendarSchedulerPort.ts` (que causava o `TS2322` apontado em `09-parecer-PEND-171-2d3d3e5-20261201.md` A5).
- **Execução de `npx tsc --noEmit` na worktree `d:\Github\Birthub-360-worktrees\handoff-59-drift-monitor-v2` (`HEAD = a3c425a5a5`):** iniciada de forma independente nesta auditoria, porém **não concluiu após >10 minutos** devido à saturação/contenção conhecida de I/O no disco `D:` (processo `node` estacionado em ~9.5s de CPU lendo `node_modules`). O comando foi encerrado para não degradar o ambiente, permanecendo **NÃO CONCLUÍDO POR TIMEOUT AMBIENTAL**. Adicionalmente, os testes unitários PEND-171 também não foram reexecutados nesta sessão.

---

## 5. Verificação de ONDA-020 e ONDA-003

- **ONDA-020 (`chore/onda-020-security-suite-failopen` @ `b7d5984d69b298f14586ea6b94e81cfb4ae41046`):** confirmada intacta via `git rev-parse`; `gitleaks git --redact` sobre `origin/main..b7d5984d69` retornou **`EXIT 0`** (3 commits, `no leaks found`). Mantido veredito **APROVADO** de `09-parecer-ONDA-020-b7d5984-20261201.md`.
- **ONDA-003 (`onda-003/ci-format-cont-20261129` @ `32a3b99ff70c51c4872b1b885a48b2db2ce49513`):** confirmada **RETIDA e intocada** via `git rev-parse`, permanecendo fora da fila até parecer válido.

---

## 6. Vereditos Individuais (Decisão Final)

| # | Branch / Ref | SHA Auditado | Veredito | Justificativa / Condição |
|---|---|---|---|---|
| 1 | `onda-036/saneado-base-squad100` | `e9fa87faa2fb0f137ce60ffed80a812a5577d148` | **APROVADO (com ressalvas herdadas)** | Saneamento Gitleaks e identidade de árvore aprovados. Mantém as ressalvas de acervo de `09-parecer-PEND-177-2f7feeaa-20261130.md` e status de base pré-formatação. |
| 2 | `onda-036/saneado-candidata-20261129` | `3ac2307523c9bbec2e9261d72c6e430536365f3e` | **REPROVADO (para publicação direta)** | Saneamento Gitleaks aprovado (`EXIT 0`), porém a árvore herda **9 arquivos `SAME-AS-BASE` sem formatação** de `ae395c348e` (reprovando no `format:check` equivalente à CI) além da pendência de ratificação de lock de `EXEC-044`. Publicar pelas branches descendentes já formatadas (`leadusecases`, `onda-021`, `onda-023`). |
| 3 | `onda-036/saneado-leadusecases` | `3d703355a9603df55649110a94ebd2784c3c4c37` | **APROVADO** | Saneamento Gitleaks aprovado (`EXIT 0`), identidade de árvore 100% preservada sobre `90eec7a5a7` (já aprovado em `09-parecer-REAUDITORIA-CRM-90eec7a-20261130.md`). |
| 4 | `onda-036/saneado-onda-021` | `4adf56f03015c8596d745a7083df6c0a842cc71b` | **APROVADO** | Saneamento Gitleaks aprovado (`EXIT 0`), identidade de árvore 100% preservada sobre `99b28068eb` (já aprovado em `09-parecer-REAUDITORIA-ONDA-021-99b2806-20261130.md`). |
| 5 | `onda-036/saneado-onda-023` | `662855f9d7d90e29e50fd823fbd3d606cdf9b053` | **APROVADO** | Saneamento Gitleaks aprovado (`EXIT 0`), identidade de árvore 100% preservada sobre `465f2af6d6` (já aprovado em `09-parecer-REAUDITORIA-ONDA-023-465f2af-20261130.md`). |
| 6 | `onda-036/saneado-pend171-drift-monitor` | `3ef5d1313fde9637751393bd217ab941adc537c4` | **BLOQUEADO** | Saneamento Gitleaks aprovado (`EXIT 0`), identidade de árvore preservada sobre `a3c425a5a5` e correção de `CalendarSchedulerPort` verificada no diff. **Bloqueado** porque `npx tsc --noEmit` não concluiu (>10 min por contenção do disco `D:`) e os testes PEND-171 não rodaram nesta sessão. Exige execução verde de `tsc --noEmit` + testes PEND-171 (local sem contenção ou CI) antes de aprovação. |
| 7 | `chore/onda-020-security-suite-failopen` | `b7d5984d69b298f14586ea6b94e81cfb4ae41046` | **APROVADO (mantido)** | Intacta e limpa no `gitleaks git --redact` (`EXIT 0`). |
| — | `onda-003/ci-format-cont-20261129` | `32a3b99ff70c51c4872b1b885a48b2db2ce49513` | **RETIDA (intocada)** | Confirmada fora da fila até parecer válido. |

> **Nota de Governança:** Este parecer atesta a conformidade técnica do saneamento Gitleaks e o estado de cada ref auditada. A liberação do NO-GO global e qualquer operação de merge/push permanecem sujeitas à autorização explícita do Orquestrador Humano.
