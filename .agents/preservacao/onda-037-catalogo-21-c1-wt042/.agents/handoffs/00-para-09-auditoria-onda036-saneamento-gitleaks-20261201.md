# HANDOFF 00 (Astra) → 09 (Silas) — Auditoria Independente do Saneamento Gitleaks (ONDA-036)

```
De: Agente 00 — Astra (Coordenador Global / Execução controlada autorizada pelo humano)
Para: Agente 09 — Silas (Auditor Independente, Squad 00)
Data: 2026-12-01
Onda: ONDA-036 (Publicação — Saneamento Controlado Gitleaks)
Status: resolvido
Prioridade: bloqueador
Bloqueador-ref: ONDA-036 / Gate Gitleaks (PASSO 0B) / AGENTS.md §24 e §40
Sprint destino: Pré-Publicação (NO-GO global vigente até parecer APROVADO + autorização humana)
```

## Problema

A ONDA-036 foi suspensa no PASSO 0B (`MISSAO_ATIVA-ONDA-036.md`) porque `gitleaks git` identificou 2 ocorrências `generic-api-key` no commit histórico compartilhado `3516394b12d5d94a12a3114dedbe8bde6f715260`, herdado por 6 das 7 refs da fila de publicação.

Em 2026-12-01, o Orquestrador Humano autorizou o saneamento controlado dos apontamentos sob as condições:
1. Comprovar tecnicamente se os 2 apontamentos são falsos positivos (sem expor valores);
2. Aplicar exceções específicas, rastreáveis e restritas aos respectivos apontamentos, sem desabilitar globalmente o Gitleaks;
3. Preservar integralmente trabalhos, commits, branches e evidências existentes (sem reescrita de histórico, sem merge na `main`, sem push/force-push/exclusão);
4. Reexecutar os gates de segurança e qualidade;
5. Encaminhar os SHAs resultantes e evidências ao Agente 09 para auditoria independente.

## Comprovação Técnica dos 2 Falsos Positivos (sem expor valores)

Ambos os achados pertencem exclusivamente ao commit `3516394b12d5d94a12a3114dedbe8bde6f715260` (`docs(gov): consolidar governanca documental, journal 24-28/11, reconciliacao de handoffs e demands DEM-20261128`, 2026-11-29T02:10:42Z):

1. **`.agents/reviews/restaura-integrations-gitleaks-pr153-97be4018-24.md:15`**
   - Regra: `generic-api-key` · Entropia: `3.816403`
   - Fingerprint `git`: `3516394b12d5d94a12a3114dedbe8bde6f715260:.agents/reviews/restaura-integrations-gitleaks-pr153-97be4018-24.md:generic-api-key:15`
   - Fingerprint `dir`: `.agents/reviews/restaura-integrations-gitleaks-pr153-97be4018-24.md:generic-api-key:15`
   - Prova técnica: documento Markdown de revisão pós-merge do PR #153 (2026-11-02) descrevendo a substituição de `tokenPlaceholder` em `ExternalCrmPanel.tsx:153`. O trecho casado é um prefixo truncado de cabeçalho JWT base64url (`{"alg":"HS256"}`) seguido de reticências literais (`...`), sem segmento de payload e sem assinatura criptográfica — estruturalmente incapaz de autenticar qualquer sessão/API. A linha 19 do próprio parecer registra confirmação do dono do produto (2026-11-02) de que todos os literais substituídos no PR #153 eram exemplos falsos sem necessidade de rotação.

2. **`.agents/skills/task-observer/scripts/validate-skill-bundle.py:2017`**
   - Regra: `generic-api-key` · Entropia: `4.812500`
   - Fingerprint `git`: `3516394b12d5d94a12a3114dedbe8bde6f715260:.agents/skills/task-observer/scripts/validate-skill-bundle.py:generic-api-key:2017`
   - Fingerprint `dir`: `.agents/skills/task-observer/scripts/validate-skill-bundle.py:generic-api-key:2017`
   - Prova técnica: inserido no dicionário de fixtures de autoteste interno (`rest = { ..., "secret": [...] }`, título `"leak"`), imediatamente adjacente a fixtures hexadecimais sequenciais dummy (`0123456789abcdef...`, linhas 2018–2019). O valor é uma string alfanumérica artificial sequencial criada exclusivamente para exercitar o detector interno de vazamentos da própria skill `task-observer`, sem chamadas de rede ou credenciais de provedor.

## Exceção Aplicada (Mínima, Restrita e Rastreável)

- **Arquivo único alterado:** `.gitleaksignore` (novo blob SHA `7ec449b9395c526fb674ed915b1f2012e4de366e`, 100% LF, `+23/-0` linhas).
- **`.gitleaks.toml` intacto** (blob `3ad73fa132` idêntico ao original em todas as 6 refs) — nenhuma regra global desabilitada, nenhum arquivo inteiro em allowlist de caminho, nenhum valor identificado reproduzido.
- **Preservação integral:** todas as 6 branches originais foram preservadas em seus SHAs exatos; os commits aditivos foram criados em 6 novas branches dedicadas (`onda-036/saneado-*`) sem reescrita de histórico e sem criação de novos worktrees no disco.

## Tabela de SHAs Resultantes para Auditoria Independente (Agente 09)

| # | Papel na ONDA-036 | Branch Original (Preservada Intocada) | SHA Original (Preservado) | Branch Resultante para Auditoria | SHA Resultante (Exato) | Delta | Gitleaks `origin/main..<sha>` | `format(LF)` CI-eq (`biome 2.5.14`) | `lint` (`biome 2.5.14`) | Árvores `src/tests/prisma/pkg/.github/.gitleaks.toml` |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Base autorizada | `feat/squad-100-criacao-20261125` | `2f7feeaa2cbee6f9620b45c712e67995e76c3c1f` | `onda-036/saneado-base-squad100` | `e9fa87faa2fb0f137ce60ffed80a812a5577d148` | `.gitleaksignore` (+23) | **PASS (0)** | n/a (base pré-format LeadUseCases) | — | **100% idênticas** |
| 2 | Candidata consolidada | `integracao/candidata-consolidada-20261129` | `ae395c348eecf84e2ee4800583233d3c575345c4` | `onda-036/saneado-candidata-20261129` | `3ac2307523c9bbec2e9261d72c6e430536365f3e` | `.gitleaksignore` (+23) | **PASS (0)** | FAIL (1) — **9 arquivos SAME-AS-BASE `ae395c348e`** | **PASS (0)** | **100% idênticas** |
| 3 | CRM Format | `fix/format-leadusecases-20261130` | `90eec7a5a77891e09c09d4bf2a1e971ab72b2d99` | `onda-036/saneado-leadusecases` | `3d703355a9603df55649110a94ebd2784c3c4c37` | `.gitleaksignore` (+23) | **PASS (0)** | **PASS (0)** (2422 arq) | **PASS (0)** | **100% idênticas** |
| 4 | ONDA-020 (já limpa) | `chore/onda-020-security-suite-failopen` | `b7d5984d69b298f14586ea6b94e81cfb4ae41046` | *(mesma — intocada)* | `b7d5984d69b298f14586ea6b94e81cfb4ae41046` | nenhum | **PASS (0)** | **PASS (0)** (parecer `09-parecer-ONDA-020-b7d5984-20261201.md`) | **PASS (0)** | **100% idênticas** |
| 5 | ONDA-021 | `onda-021/p2-integracoes-transplante` | `99b28068ebd8fe16900bf6e371bc1c2b385fd1b0` | `onda-036/saneado-onda-021` | `4adf56f03015c8596d745a7083df6c0a842cc71b` | `.gitleaksignore` (+23) | **PASS (0)** | **PASS (0)** (2431 arq) | **PASS (0)** | **100% idênticas** |
| 6 | ONDA-023 | `onda-023/p2-cobertura-formato` | `465f2af6d616f067f75b8f0b700021cd3cc60a0d` | `onda-036/saneado-onda-023` | `662855f9d7d90e29e50fd823fbd3d606cdf9b053` | `.gitleaksignore` (+23) | **PASS (0)** | **PASS (0)** (2422 arq) | **PASS (0)** | **100% idênticas** |
| 7 | PEND-171 Drift Monitor | `handoff/59-drift-monitor-bitrix-v2` | `a3c425a5a5abe1730878d314f9bc431366fd719e` *(pai `4726419b89`)* | `onda-036/saneado-pend171-drift-monitor` | `3ef5d1313fde9637751393bd217ab941adc537c4` | `.gitleaksignore` (+23) | **PASS (0)** | **PASS (0)** (2432 arq) | **PASS (0)** | **100% idênticas** |

### Ref Retida (FORA da fila até parecer válido)
- `onda-003/ci-format-cont-20261129` @ `32a3b99ff70c51c4872b1b885a48b2db2ce49513` — **RETIDA e intocada** (confirmado via `git rev-parse`).

### Nota de Transparência sobre #7 (`onda-036/saneado-pend171-drift-monitor` @ `3ef5d1313f`)
- A branch `handoff/59-drift-monitor-bitrix-v2` recebeu antes desta sessão o commit `a3c425a5a5abe1730878d314f9bc431366fd719e` (`fix(cadence): tipar googleEventId nullable em CalendarSchedulerPort (PEND-171 / ONDA-021 P0-03)`, 1 arquivo `src/features/cadence/domain/scheduling.ts`, `+6/-2`), que endereça diretamente o `TS2322` apontado em `09-parecer-PEND-171-2d3d3e5-20261201.md` (A5).
- A execução local de `tsc --noEmit` em `handoff-59-drift-monitor-v2` excedeu 90s sem conclusão devido à saturação conhecida do disco `D:` e foi interrompida — portanto **`tsc --noEmit` sobre `a3c425a5a5`/`3ef5d1313f` está classificado como NÃO CONCLUÍDO POR TIMEOUT AMBIENTAL** e requer verificação independente pelo Agente 09 (ou CI) antes de aprovação para publicação.

## Evidências de Segurança e Controle Negativo

1. **Gitleaks `git` (`8.30.1`):** 7/7 refs com `EXIT 0` (`no leaks found`) sobre `origin/main..<sha>` utilizando `.gitleaks.toml` e `.gitleaksignore` extraídos do próprio SHA auditado.
2. **Gitleaks `dir` (`8.30.1`):** `EXIT 0` em ambos os arquivos usando o blob `.gitleaksignore` commitado (`7ec449b939`).
3. **Controle negativo:** arquivo sintético contendo credencial fictícia em outra linha foi **imediatamente bloqueado (`EXIT 1`)** com o mesmo `.gitleaksignore` commitado — comprovando que o Gitleaks permanece ativo e restrito exclusivamente aos 2 fingerprints.
4. **Varredura de PII e literais no delta:** `piiClean=true` em 6/6 commits aditivos (zero CPF/CNPJ/e-mail/telefone e zero fragmentos dos valores identificados).
5. **Preservação verificada:** 8/8 branches originais intactas em seus SHAs exatos + `onda-003/ci-format-cont-20261129` intacta em `32a3b99ff70c51c4872b1b885a48b2db2ce49513`.

## Alteração necessária (Solicitação ao Agente 09)

Emitir parecer independente em `.agents/reviews/` (template `.agents/templates/PARECER_REVIEW.md`) cobrindo:
1. Validação técnica da classificação de falso positivo dos 2 apontamentos em `3516394b12` (sem expor valores);
2. Conformidade do blob `.gitleaksignore` (`7ec449b9395c526fb674ed915b1f2012e4de366e`) quanto à restrição por fingerprint exato e ausência de enfraquecimento global;
3. Veredito individual (`APROVADO | REPROVADO | BLOQUEADO`) para cada um dos 6 novos SHAs saneados (`e9fa87faa2`, `3ac2307523`, `3d703355a9`, `4adf56f030`, `662855f9d7`, `3ef5d1313f`), com atenção especial a `a3c425a5a5`/`3ef5d1313f` (`tsc --noEmit` + testes PEND-171) e à herança dos 9 arquivos `SAME-AS-BASE` na candidata `3ac2307523`;
4. Confirmação da manutenção de `b7d5984d69` (ONDA-020) e da retenção de `32a3b99ff7` (ONDA-003).

## Teste esperado

Reexecução independente de `gitleaks git --redact` sobre `origin/main..<sha>` com os arquivos do próprio SHA, conferência de identidade de árvore (`git rev-parse <orig>:src == <new>:src`), conferência de controle negativo e verificação de `tsc`/testes pendentes em `3ef5d1313f`.

## Contexto adicional

- Relatório consolidado completo: `.agents/runs/20261201-onda-036-saneamento-gitleaks-relatorio.md`.
- Pedido paralelo de reavaliação CRLF/LF da ONDA-045: `.agents/handoffs/00-para-09-reavaliacao-crlf-blob-lf-onda045-20261201.md`.
- **NO-GO global permanece vigente.** Nenhum push, PR, merge ou deploy foi executado.

## Resolução (Agente 09)

- **Data:** 2026-12-03
- **Pareceres de auditoria independente emitidos (ponteiros oficiais):**
  - `.agents/reviews/09-parecer-ONDA-036-SANEAMENTO-20261201.md` (auditoria independente das 6 branches `onda-036/saneado-*`, validação dos 2 FPs em `3516394b12`, `.gitleaksignore` `7ec449b939`, controle negativo `EXIT 1`, identidade de árvores e Gitleaks `EXIT 0`, manutenção de `b7d5984d69` e retenção de `32a3b99ff7`).
  - `.agents/reviews/09-parecer-ONDA-036-PRs557-562-saneadas-20261201.md` (auditoria independente das PRs `#557–#562` mirando `3ac2307523`, incluindo bloqueio `R-BASE` e ressalva `T1` M-P0-07).
  - `.agents/reviews/09-parecer-SWARM-PENDENCIAS-ONDA036-045-003-20261203.md` (auditoria complementar do enxame 2026-12-03 cobrindo `agente/102-candidata-format-tsc-verde` @ `c2b93f5c27`, `onda-003/ci-format-cont-20261129` @ `32a3b99ff70c`, `agente/99-res045-waivers-trivy` @ `041b3aa349`, `agente/94-ci-eol-allowghsas` @ `f87e32ecea`, `agente/08-res045-waivers-doc-e-auditlog` @ `682053575a` e `agente/95-res045-dependabot-remediation` @ `28a1898c45`).
- **Handoff encerrado como `resolvido`** (o levantamento de **NO-GO** para merge/push/deploy permanece decisão exclusiva do Orquestrador Humano).
