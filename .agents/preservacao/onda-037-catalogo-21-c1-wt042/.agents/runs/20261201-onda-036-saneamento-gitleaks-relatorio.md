# ONDA-036 — Relatório Consolidado de Saneamento Controlado Gitleaks e Governança (2026-12-01)

- **Agente / Onda / Branches:** Agente 00 (Astra — Coordenação / Execução controlada autorizada pelo Orquestrador Humano) · ONDA-036 (com reflexos de governança em ONDA-045, ONDA-003, ONDA-007 e ONDA-025)
- **Data:** 2026-12-01
- **Status Global:** **NO-GO GLOBAL VIGENTE** — Nenhum push, PR, merge na `main`, deploy, force-push, exclusão de branch ou reescrita de histórico foi executado. Aguardando parecer independente do Agente 09 (Silas) e autorização expressa do Orquestrador Humano para publicação.
- **Lock atualizado:** `.agents/MISSAO_ATIVA-ONDA-036.md`

---

## 1. Suposições feitas

1. Nenhuma branch existente ou worktree ativa/bloqueada (`locked initializing`) seria mutada: o saneamento aditivo foi aplicado exclusivamente por meio de novas branches não destrutivas (`onda-036/saneado-*`) criadas via Git plumbing com índice isolado (`GIT_INDEX_FILE` temporário), preservando integralmente todas as branches, commits, worktrees e pareceres pré-existentes.
2. A exceção mais restrita e segura compatível com o gate de CI (`gitleaks/gitleaks-action@v3.0.0` + `gitleaks git` local) sem reescrever o commit `3516394b12` é a supressão por **fingerprint exato** (`commit:arquivo:regra:linha` + equivalente `dir` `arquivo:regra:linha`) em `.gitleaksignore`, mantendo `.gitleaks.toml` intocado e todas as regras de detecção 100% ativas.
3. Em `handoff/59-drift-monitor-bitrix-v2`, cujo HEAD avançou antes desta sessão para `a3c425a5a5` (commit de correção do `CalendarSchedulerPort` sobre `4726419b89`), a branch saneada partiu do HEAD atual (`a3c425a5a5`), registrando explicitamente ambos os SHAs para auditoria do Agente 09.
4. O autor não pode autoaprovar a entrega (AGENTS.md §40 / DEC-H06): os SHAs resultantes e as evidências foram encaminhados formalmente ao Agente 09 (Silas).

---

## 2. Comprovação Técnica dos 2 Apontamentos Gitleaks (Item 1 — sem expor valores)

Varredura executada com `gitleaks 8.30.1` (`--redact --config .gitleaks.toml`) sobre `origin/main..integracao/candidata-consolidada-20261129` e inspeção direta dos blobs do commit `3516394b12d5d94a12a3114dedbe8bde6f715260`:

| # | Arquivo e Linha | Regra / Entropia | Fingerprint `git` / `dir` | Classificação | Comprovação Técnica (sem expor valores) |
|---|---|---|---|---|---|
| 1 | `.agents/reviews/restaura-integrations-gitleaks-pr153-97be4018-24.md:15` | `generic-api-key` · `3.816403` | `3516394b12d5d94a12a3114dedbe8bde6f715260:.agents/reviews/restaura-integrations-gitleaks-pr153-97be4018-24.md:generic-api-key:15` e `.agents/reviews/restaura-integrations-gitleaks-pr153-97be4018-24.md:generic-api-key:15` | **FALSO POSITIVO COMPROVADO** | Documento histórico de parecer (PR #153, 2026-11-02) descrevendo a remoção do placeholder de UI `tokenPlaceholder` em `ExternalCrmPanel.tsx:153`. O trecho casado contém exclusivamente o prefixo truncado base64url de um cabeçalho JWT (`{"alg":"HS256"}`) seguido de reticências literais (`...`), sem payload nem assinatura — estruturalmente impossível de ser credencial ativa. Confirmado pelo dono do produto em 2026-11-02 (linha 19 do mesmo parecer). Sem execução em runtime. |
| 2 | `.agents/skills/task-observer/scripts/validate-skill-bundle.py:2017` | `generic-api-key` · `4.812500` | `3516394b12d5d94a12a3114dedbe8bde6f715260:.agents/skills/task-observer/scripts/validate-skill-bundle.py:generic-api-key:2017` e `.agents/skills/task-observer/scripts/validate-skill-bundle.py:generic-api-key:2017` | **FALSO POSITIVO COMPROVADO** | Fixture sintética dentro do dicionário de autoteste da própria skill (`rest = { ..., "secret": [...] }`, título `"leak"`), ladeada por digests hexadecimais sequenciais dummy (`0123456789abcdef...`, linhas 2018–2019). O padrão é uma sequência alfanumérica artificial criada intencionalmente para validar o detector de vazamentos do validador de skills. Zero chamadas de rede, zero integração produtiva. |

- **Item 3 (Credenciais reais):** **NÃO APLICÁVEL** aos 2 apontamentos da ONDA-036 (ambos comprovados como falsos positivos). As credenciais históricas reais previamente triadas na ONDA-045/PEND-179 (R1–R8 em `.agents/handoffs/99-para-00-pend179-triagem-e-waivers.md`) permanecem registradas como pendência humana de rotação na ONDA-045.

---

## 3. Plano Executado e Exceções Aplicadas (Itens 2, 4, 5 e 6)

| Etapa | Critério | Resultado |
|---|---|---|
| 1. Comprovar 2 FPs em `3516394b12` | Inspeção de blobs + `gitleaks --redact` sem expor valores | **VALIDADO** (2/2 FPs comprovados tecnicamente) |
| 2. Aplicar exceções restritas por fingerprint | Apenas `.gitleaksignore` alterado (`+23/-0`, blob `7ec449b9395c526fb674ed915b1f2012e4de366e`); `.gitleaks.toml` intacto | **IMPLEMENTADO E TESTADO** |
| 3. Preservar trabalhos/branches/commits | 8/8 branches originais intactas + `onda-003/ci-format-cont-20261129` intacta + 0 reescritas | **VALIDADO** |
| 4. Reexecutar gates de segurança | `gitleaks git` 7/7 `PASS(0)`, `gitleaks dir` 2/2 `PASS(0)`, controle negativo `EXIT 1` (capturado), PII delta limpo | **VALIDADO** |
| 5. Reexecutar gates de qualidade equivalentes à CI | `biome 2.5.14 format --line-ending=lf` + `lint` sobre blobs LF extraídos; `tsc --noEmit` em `handoff-59-drift-monitor-v2` | **PARCIALMENTE VALIDADO** (4 refs `format(LF)+lint` 100% PASS; candidata `3ac2307523` `lint PASS` + 9 arq `format` `SAME-AS-BASE`; `tsc` interrompido por timeout ambiental >90s no disco D:) |
| 6. Encaminhar SHAs ao Agente 09 | Handoff `00-para-09-auditoria-onda036-saneamento-gitleaks-20261201.md` criado | **CONCLUÍDO (aguardando parecer 09)** |
| 7. Solicitar reavaliação CRLF/LF | Medição empírica 4×2 sobre `35382321d9` e `5e1c374a4e` + handoff `00-para-09-reavaliacao-crlf-blob-lf-onda045-20261201.md` | **CONCLUÍDO (aguardando parecer 09)** |
| 8. Reter ONDA-003 e bloquear ONDAS 007/025 | `onda-003/ci-format-cont-20261129` intocada; bloqueios 007/025 reafirmados | **VALIDADO** |
| 9. Registrar pendências residuais ONDA-045 | 4 pendências registradas com responsáveis e critérios em `20261201-onda-045-pendencias-residuais.md` | **CONCLUÍDO** |
| 10. Atualizar locks/relatórios/inventários | `MISSAO_ATIVA-ONDA-036.md`, `MISSAO_ATIVA-ONDA-045.md`, `MISSAO_ATIVA-ONDA-007.md`, `20261130-onda-025-pre-requisitos.md`, `ESTADO_ATUAL.md` | **CONCLUÍDO** |

---

## 4. Tabela Consolidada de SHAs Resultantes e Gates (ONDA-036)

| Ref Original (Preservada) | SHA Original | Branch Saneada (Nova, Aditiva) | SHA Resultante | Gitleaks `git` (`origin/main..<sha>`) | `biome format` (LF CI-eq) | `biome lint` | Identidade `src/tests/prisma/pkg/.github/.gitleaks.toml` | PII/Literais Delta | Status Auditoria 09 |
|---|---|---|---|---|---|---|---|---|---|
| `feat/squad-100-criacao-20261125` | `2f7feeaa2cbe` | `onda-036/saneado-base-squad100` | `e9fa87faa2fb0f137ce60ffed80a812a5577d148` | **PASS (0)** (11.9s) | n/a (base pré-CRM format) | — | **100% idêntica** | **LIMPO** | Encaminhado ao 09 |
| `integracao/candidata-consolidada-20261129` | `ae395c348eec` | `onda-036/saneado-candidata-20261129` | `3ac2307523c9bbec2e9261d72c6e430536365f3e` | **PASS (0)** (9.7s) | FAIL (1) — **9 arq SAME-AS-BASE `ae395c348e`** | **PASS (0)** | **100% idêntica** | **LIMPO** | Encaminhado ao 09 |
| `fix/format-leadusecases-20261130` | `90eec7a5a778` | `onda-036/saneado-leadusecases` | `3d703355a9603df55649110a94ebd2784c3c4c37` | **PASS (0)** (8.9s) | **PASS (0)** (2422 arq) | **PASS (0)** | **100% idêntica** | **LIMPO** | Encaminhado ao 09 |
| `chore/onda-020-security-suite-failopen` | `b7d5984d69b2` | *(preservada intocada — já limpa)* | `b7d5984d69b298f14586ea6b94e81cfb4ae41046` | **PASS (0)** (6.1s) | **PASS (0)** (parecer 09 prévio) | **PASS (0)** | **100% idêntica** | **LIMPO** | **APROVADO** (`09-parecer-ONDA-020-b7d5984-20261201.md`) |
| `onda-021/p2-integracoes-transplante` | `99b28068ebd8` | `onda-036/saneado-onda-021` | `4adf56f03015c8596d745a7083df6c0a842cc71b` | **PASS (0)** (25.0s) | **PASS (0)** (2431 arq) | **PASS (0)** | **100% idêntica** | **LIMPO** | Encaminhado ao 09 |
| `onda-023/p2-cobertura-formato` | `465f2af6d616` | `onda-036/saneado-onda-023` | `662855f9d7d90e29e50fd823fbd3d606cdf9b053` | **PASS (0)** (15.9s) | **PASS (0)** (2422 arq) | **PASS (0)** | **100% idêntica** | **LIMPO** | Encaminhado ao 09 |
| `handoff/59-drift-monitor-bitrix-v2` | `a3c425a5a5ab` *(pai `4726419b89`)* | `onda-036/saneado-pend171-drift-monitor` | `3ef5d1313fde9637751393bd217ab941adc537c4` | **PASS (0)** (15.8s) | **PASS (0)** (2432 arq) | **PASS (0)** | **100% idêntica** | **LIMPO** | Encaminhado ao 09 (`tsc` pendente por timeout local) |
| `onda-003/ci-format-cont-20261129` | `32a3b99ff70c` | **RETIDA (intocada)** | `32a3b99ff70c51c4872b1b885a48b2db2ce49513` | não aplicável (retida) | — | — | Intocada | — | **RETIDA até parecer válido** |

---

## 5. Reavaliação do REPROVADO Relacionado a CRLF (Item 7)

Em aderência à Verdade Operacional (AGENTS.md §30 e §35):
- **`35382321d9:src/lib/audit/__tests__/audit.unit.test.ts` (`CR=0, LF=93`):** sob `biome 2.5.14 format --line-ending=lf` (equivalente exato à CI Linux), retorna **`EXIT 1`** por violação real na linha 77 (`len=103 > lineWidth 100`). Logo, o `REPROVADO` da leva 2-b sobre `35382321d9` **não era falso-positivo de CRLF** — o Adendo anterior em `20261130-onda-036-publicacao-relatorio.md` foi formalmente corrigido.
- **`5e1c374a4e:src/lib/audit/__tests__/audit.unit.test.ts` (`CR=0, LF=95`):** o commit de correção da Agente 08 (Dora) passa com **`EXIT 0`** (`Checked 1 file in 28ms`) sob medição exata em blob LF (`--line-ending=lf`), e já possui `APROVADO_COM_RESSALVAS` na leva 3 (`20261201-agente09-reauditoria-leva3-followups.md`).
- **Artefato CRLF confirmado empiricamente:** sobre o mesmo blob LF de `5e1c374a4e`, executar `biome format` sem `--line-ending=lf` no Windows (`lineEnding: "auto"`) gera **falso vermelho em todas as 95 linhas** (`EXIT 1`), e executar `--line-ending=lf` sobre cópia CRLF também gera falso vermelho em todas as linhas.
- **Handoff formal enviado ao Agente 09:** `.agents/handoffs/00-para-09-reavaliacao-crlf-blob-lf-onda045-20261201.md`.

---

## 6. Arquivos alterados / criados

- **Commits Git nas 6 novas branches `onda-036/saneado-*`:** exclusivamente `.gitleaksignore` (blob `7ec449b9395c526fb674ed915b1f2012e4de366e`, `+23/-0` linhas). Zero arquivos de código modificados.
- **Governança no checkout principal (`.agents/`):**
  - `.agents/runs/20261201-onda-036-saneamento-gitleaks-relatorio.md` (novo)
  - `.agents/runs/20261201-onda-045-pendencias-residuais.md` (novo)
  - `.agents/handoffs/00-para-09-auditoria-onda036-saneamento-gitleaks-20261201.md` (novo)
  - `.agents/handoffs/00-para-09-reavaliacao-crlf-blob-lf-onda045-20261201.md` (novo)
  - `.agents/MISSAO_ATIVA-ONDA-036.md` (atualizado — histórico preservado)
  - `.agents/runs/20261130-onda-036-publicacao-relatorio.md` (adendo de correção e continuidade)
  - `.agents/MISSAO_ATIVA-ONDA-045.md` e `.agents/runs/20261130-onda-045-relatorio.md` (adendo de pendências residuais)
  - `.agents/MISSAO_ATIVA-ONDA-007.md` e `.agents/runs/20261130-onda-025-pre-requisitos.md` (reafirmação de bloqueios)
  - `.agents/ESTADO_ATUAL.md` (estado e inventário consolidados atualizados)

## 7. Comandos executados e resultados

- `gitleaks git --redact --config .gitleaks.toml --log-opts="3516394b12~1..3516394b12"` → 2 achados confirmados (`generic-api-key`, entropias `3.816403` e `4.812500`, valores redactados).
- `gitleaks dir --redact` nos 2 arquivos → fingerprints `dir` exatos confirmados.
- `check-crlf.mjs` (`biome 2.5.14` direto sobre blobs LF e cópias CRLF de `35382321d9` e `5e1c374a4e`) → `35382321d9` LF `EXIT 1` (L77=103 > 100); `5e1c374a4e` LF `--line-ending=lf` **`EXIT 0`**; `5e1c374a4e` LF `auto` `EXIT 1` (artefato CRLF).
- `create-saneamento-branches.mjs` (Git plumbing isolado) → 6 branches `onda-036/saneado-*` criadas com `.gitleaksignore` blob `7ec449b939`.
- `verify-onda036-gates.mjs` → **7/7 `gitleaks git PASS(0)`**, **2/2 `gitleaks dir PASS(0)`**, **controle negativo `EXIT 1` (capturado)**, **6/6 `trees=true` e `piiClean=true`**, **8/8 originais intactas**, **`onda-003` retida intacta**.
- `verify-quality-gates.mjs` (`biome 2.5.14` sobre arquivo LF extraído de cada SHA) → `leadusecases`, `onda-021`, `onda-023`, `pend171-drift-monitor` = **`format(LF) PASS(0)` + `lint PASS(0)`**; `candidata-20261129` = **`lint PASS(0)`** + `format(LF) FAIL(1)` pelos 9 arquivos `SAME-AS-BASE`.
- `node .../tsc --noEmit` em `handoff-59-drift-monitor-v2` → **NÃO CONCLUÍDO POR TIMEOUT AMBIENTAL (>90s no disco D:)**; diff `a3c425a5a5` inspecionado estaticamente (`CalendarSchedulerPort.createEvent` agora retorna `googleEventId: string | null`).

## 8. Handoffs abertos

1. `.agents/handoffs/00-para-09-auditoria-onda036-saneamento-gitleaks-20261201.md` (Agente 09 — Silas, auditoria dos 6 novos SHAs + ONDA-020).
2. `.agents/handoffs/00-para-09-reavaliacao-crlf-blob-lf-onda045-20261201.md` (Agente 09 — Silas, reavaliação/reconciliação CRLF vs blob LF em `35382321d9`/`5e1c374a4e`).

## 9. Aprendizados reutilizáveis

- Supressão por fingerprint exato em `.gitleaksignore` (`git` + `dir`) permite sanear falsos positivos históricos sem reescrever histórico, sem abrir path-allowlists amplas e preservando 100% da capacidade de detecção de novos vazamentos (provada por controle negativo).
- Git plumbing com `GIT_INDEX_FILE` temporário permite criar commits aditivos cirúrgicos em branches novas sem tocar worktrees `locked initializing` nem agravar saturação de disco (`D:` ~98%).
- Sempre validar alegações de "falso-positivo de CRLF" diretamente contra `git cat-file blob` (`CR=0`) + `biome format --line-ending=lf` antes de pedir reversão de parecer.

## 10. Pendências e Riscos

- **ONDA-036:** aguarda parecer `APROVADO` do Agente 09 (Silas) nos 6 novos SHAs + confirmação de `tsc`/testes em `3ef5d1313f` + autorização expressa do Orquestrador Humano para publicação.
- **ONDA-003 (`onda-003/ci-format-cont-20261129` @ `32a3b99ff70c`):** mantida **RETIDA** até parecer válido.
- **ONDA-045:** 4 pendências residuais registradas em `.agents/runs/20261201-onda-045-pendencias-residuais.md` (`RES-045-01`..`04`).
- **ONDAS 007 e 025:** mantidas **BLOQUEADAS** até atendimento integral das respectivas pré-condições.
- **Risco ambiental:** disco `D:` (~98%) e ~160 worktrees seguem impedindo `tsc` e workers Vitest locais — validação dinâmica final depende de CI ou saneamento prévio de ambiente.
