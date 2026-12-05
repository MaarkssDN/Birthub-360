# ORDEM DE TRABALHO — pendências levantadas em 2026-12-04

Autor: Agente 00 (Astra). Status: **NO-GO mantido**. Nada aqui foi mergeado, apagado ou movido.
Objetivo humano: levar tudo para a nuvem (um clone/worktree por agente) e só depois liberar espaço local.
Base de comparação: `origin/integracao/consolidacao-final` (PR #567). Repositório **público**: nada de dump,
`.env`, chave, log com PII ou backup vai para o GitHub (AGENTS.md §24, B-14).

## 1. Números do levantamento
| Item | Qtde |
|---|---|
| Branches locais do repo principal (D:) | 390 |
| Já contidas na consolidação (sem PR) | 285 |
| Com trabalho único → PR rascunho aberto | 75 (todas abertas, base `integracao/consolidacao-final`) |
| Branches do Wave S1 (Sonar) com PR rascunho | #575–#583 (ver §3) |
| Snapshots retidos (varredura de segredos antes) | 3: `preservacao/checkout-principal-20261126`, `preservacao/main-checkout-20261130`, `burnished-jacquard` |
| Pastas lidas em C:/D: | ~55 (Git: 27 · sem Git: 28) |

## 2. Itens que NÃO estão no GitHub e exigem ação antes de apagar o disco
Prioridade P0 = risco de perda de trabalho. Contagem "sem commit" = arquivos modificados/novos.

| P | Pasta | Branch | Sem commit | Commits fora da consolidação | Ação |
|---|---|---|---|---|---|
| P0 ✔ | `C:\Github\Birthub-360` | onda-037-catalogo-21-c1 | 540 | 1 | **Preservado: PR #680** (539 arquivos, varredura de segredos 0). Falta só o 1 commit local |
| P0 ✔ | `C:\Github\wt-saneamento-integracao` | integration/saneamento-20261124 | 0 reais | 0 | Verificado: 4559 "apagados" = nunca baixados; nada a preservar |
| P0 ✔ | `C:\Github\wt-handoff-devin-central` | chore/handoff-devin-central-operacao-20261121 | 0 reais | 0 | Verificado: 1218 "apagados" = nunca baixados; nada a preservar |
| P1 | `C:\Github\Birthub-360-resgate-worktrees` | integracao/onda-8 | 13 | 4 | Commitar 13 + conferir 4 commits (branch `integracao/onda-8` tem PR rascunho) |
| P1 | `C:\Github\Birthub-360-wt-recuperacao` | agente/00-recuperacao-onda-consolidacao-20261124 | 0 | 27 | PR #549 (rascunho antigo) já existe — comparar SHAs |
| P1 | `C:\Users\Marcelo\birthub-wt\onda-046` | onda-046/context-lean-validators | 1 | 9 | PR rascunho aberto; commitar o 1 arquivo |
| P1 | `C:\Github\birthub-agente-102` | agente/102-celula-01-urlparams | 1 | 0 | Commitar o 1 arquivo |
| P1 | `C:\Github\birthub-360-repo` | agente/00-handoff-reconciliacao-20261120 | 0 | ? | Conferir se a branch existe no remoto |

### 2.1 Worktrees sem metadata Git (8 pastas podadas) — VERIFICADO em 2026-12-05
`wt-08-dsr`, `wt-15-cve-tools`, `wt-310-extract`, `wt-368-rebase`, `wt-399-fix`, `wt-402-fix`, `wt-cadence-fix`,
`Birthub-360-audit-main`. Método: hash de cada arquivo contra o banco de objetos (independe do HEAD perdido).
Resultado: 9–13 arquivos por pasta com conteúdo que nunca foi commitado (`.prettierignore`, `docker-compose*.yml`,
`.bat` de iniciar/parar servidor, `playwright.config.ts`, `voicehub-persistence.test.ts`, `worker-crm.ts`,
`worker-extracoes.ts`, `RUNBOOK.md`; `wt-310-extract` também 27 arquivos de `coverage/`). São versões antigas de arquivos
que hoje existem na consolidação; **nenhum arquivo sensível por extensão**. `seed_users.ts` contém e-mails reais (PII):
**NÃO vai ao GitHub** — copiar para local privado se quiser guardar. Não publicado (baixo valor). Os "0 diferenças"
da versão anterior deste documento eram timeouts e foram descartados.
Fora deste grupo: `wt-saneamento-final-v3`, `wt-466-fix` (HEAD quebrado) — **não verificados, NÃO apagar**.

### 2.1b Varredura dos 107 worktrees marcados na matriz BZ-O01 (102 de 107 concluídos)
Dos 102: 31 tinham arquivos modificados/novos reais → preservados em **PRs rascunho #662–#693** (um por worktree,
exceto 085 que só tinha `node_modules`), em `.agents/preservacao/<nome>/` sobre `integracao/consolidacao-final`, com
`MANIFEST.md` (origem, HEAD, contagem). Filtros: sem `node_modules*`, coverage, build, `.env/.sql/.log/chaves`,
`seed_users`, >5 MB ou padrão de segredo (0 descartados). Contagens enormes de "apagados" (milhares) são arquivos que o
worktree nunca baixou, não trabalho perdido. Principais: #680 checkout principal (539 arquivos), #668/#670/#671/#672/#673
(~180 cada, squads S00/S40/S50/S60/S90), #693 (17), demais ≤ 11.
**Fechamento (106 de 107 lidos):** os 4 que faltavam foram lidos: `wt-onda-020-seguranca` e `wt-recovery-45` limpos;
`birthub-agente-102` (1 arquivo) → #695; copilot `maarkssdn-reimagined-fishstick` (4 pareceres do 09) → #696. O 107º é o
worktree desta sessão (não lido; só tem os 3 docs de orquestração ainda não commitados). Os SEM_GIT da 1ª rodada
foram relidos com sucesso na 2ª. PRs #662–#693 contêm fixtures com e-mails de teste e 2 e-mails pessoais do dono do projeto —
revisar antes de qualquer merge (nunca devem ser mergeados; são cofre de trabalho).

### 2.2 Pastas sem Git (classificar: duplicata / descartável / única)
- C: `Birthub-360-PRESERVACAO-20261128` (5), `Github\Birthub-360-backups` (15), `Github\Birthub-360-preservacao-20261125` (4),
  `Github\Birthub-360-preservacao-20261127` (19), `Github\Birthub-360-worktrees` (115), `Github\Birthub-360-wt` (5),
  `Github\_backups` (3), `Github\_conductorx-scaffold-git-backup` (11), `Github\bh360-onda020-src` (17),
  `Github\Central-de-Auditoria-e-Handoffs` (4), `Github_ORIGEM_TEMP_MIGRACAO` (2), `wt-395-fix` (2).
- Desktop: `HOMOLOGACAO-BIRTHUB-360-20261130` (13), `INTEGRACAO-LOTES-BIRTHUB-360-20261202` (14).
- `birthub-wt\birth-zero` (21).
- D: `Birthub-360-ARQUIVO` (19), `PRESERVACAO` (21), `AUDITORIA_GLOBAL_WORKTREES` (28), `GITHUB_MIGRATION_AUDIT` (8),
  `artifact-backup-birthub-360` (6), `43 ONDAS` (3), `44 ONDAS` (5), `BIRTHUB_AOC_EVIDENCIAS` (1),
  `CGithub_ORIGEM_TEMP_MIGRACAO` (2), `copilot-worktrees` (1), `GithubBirthub-360-worktreesonda-029-waivers` (1).
Regra: documento/relatório (`.md`, `.csv` sanitizado) → pode ir ao repo em branch de preservação;
dump, backup de banco, `.env`, evidência com PII, binário grande → **fora do GitHub público**, guardar em armazenamento privado.

### 2.3 Já provado contido (candidatas a apagar DEPOIS do §5)
Worktrees com 0 sem commit e 0 fora da consolidação: `bh360-ci-fix`, `wt-recovery-45`, `birthub-wt\lote-4`, `lote-6`,
`onda-017-exec`, `onda-025-limpo`, `silas-codex-lote4-5c4a2c3`, `valida-lote-3`, `valida-lote-4`.

## 3. Wave S1 (Sonar) — PRs rascunho, SEM validação
Código escrito, vitest/tsc/lint/biome NÃO executados. Continuar na nuvem. Base: `integracao/consolidacao-final`.
#575 Léo (36) · #576 Ravi (40) · #577–#583 demais (conferir título). Pendências locais: Amon (43) commit preso por
`index.lock`; Léo tem correção S6853 pós-commit; push de Luna (56) e Orion (70) foi recusado ("cannot lock ref") — repetir.

## 4. Ordem de trabalho recomendada (AGENTS.md §19)
1. **Segurança de dados primeiro:** varredura de segredos nos 3 snapshots e nas pastas P0 antes de qualquer push.
2. **Schema/migrações/contratos:** `agente/21-openapi-*`, `onda-029/*`, `fix/pend140-infra-migrations-resilience`.
3. **Segurança aplicada e LGPD:** `onda-029/pii-logs`, `waivers*` (RES-045), `fix/onda013-voice-pii-b07-stop`, `devin/20261204-sanitizer-pii`.
4. **Domínio:** Bitrix (`devin/...-bitrix-sync-ttl`, `fix/pend140-onda012-*`), voz B-07 (`devin/...-voz-b07`), feature flags (`devin/...-featureflag-p2021`), WhatsApp.
5. **UX/design:** `agente/30-aurora-glass-v32`, `agente/33-*`, `feat/pend140-dashboard-ui-aurora-v2`.
6. **Preservação/handoff (baixo risco):** branches `onda-035/*`, `*-preservacao`, `harvest/*`.
7. **QA/gates:** Wave S1 (Sonar) com Silas (09) por SHA; depois integração via Tess (94) com ordem humana.
Uma regra por agente na nuvem: um clone/worktree próprio, uma branch, um PR; propriedade conforme `.agents/MATRIZ_PROPRIEDADE.md`.

## 5. Critério para liberar espaço local (nada é apagado por este documento)
Só entra na lista "pode apagar" a pasta que tiver: (a) 0 arquivos sem commit **ou** arquivos comprovadamente no GitHub;
(b) todos os commits presentes no remoto (comparação de SHA); (c) nenhum item sensível sem destino privado definido;
(d) confirmação humana explícita.

## 6. Lista das 75 branches com PR rascunho
(tabela gerada de `prs.out` abaixo)

| PR | Branch | Commits |
|---|---|---|
| #584 | `agente/08-res045-waivers-doc-e-auditlog` | 1 |
| #585 | `agente/102-candidata-format-tsc-verde` | 2 |
| #586 | `agente/102-celula-01-urlparams-preservacao` | 1 |
| #587 | `agente/21-openapi-fuzz-404` | 3 |
| #588 | `agente/21-openapi-fuzz-503` | 1 |
| #589 | `agente/30-aurora-glass-v32` | 1 |
| #590 | `agente/33-componentes-base` | 2 |
| #591 | `agente/33-tokens-fundamentos` | 1 |
| #592 | `agente/42-stage-transitions-s40-preservacao` | 1 |
| #593 | `agente/50-dailyplan-idor-s50-preservacao` | 2 |
| #594 | `agente/94-ci-eol-allowghsas` | 2 |
| #595 | `agente/99-res045-waivers-trivy` | 1 |
| #596 | `analyze_merged_worktrees-preservacao` | 1 |
| #597 | `chore/pend140-governance-docs-k6` | 1 |
| #598 | `devin/20261204-bitrix-sync-ttl` | 1 |
| #599 | `devin/20261204-featureflag-p2021` | 1 |
| #600 | `devin/20261204-sanitizer-pii` | 2 |
| #601 | `devin/20261204-voz-b07` | 1 |
| #602 | `docs/design-fase0-adr` | 1 |
| #603 | `feat/gemini-api-suite` | 1 |
| #604 | `feat/pend140-dashboard-ui-aurora-v2` | 1 |
| #605 | `fix/onda003-pr549-ci` | 28 |
| #606 | `fix/onda009-trivy-waivers-20261129` | 1 |
| #607 | `fix/onda7-biome-format-v2` | 1 |
| #608 | `fix/pend140-onda012-whatsapp-email` | 1 |
| #609 | `fix_remote_gates_squad100` | 2 |
| #610 | `global_birthub_audit_diagnosis-preservacao` | 1 |
| #611 | `handoff/96-session-password-hash-preservacao` | 1 |
| #612 | `harvest/044-b-swarm60-voz` | 2 |
| #613 | `integracao/candidata-consolidada-20261129` | 1 |
| #614 | `integracao/identidade-unificada` | 2 |
| #615 | `integracao/lote-5` | 3 |
| #616 | `integracao/onda-8` | 4 |
| #617 | `integracao/onda-8-preservacao` | 5 |
| #618 | `onda-003/ci-format-cont-20261129` | 29 |
| #619 | `onda-003/pend101-recuperacao-testes` | 1 |
| #620 | `onda-018/p2-pr549` | 29 |
| #621 | `onda-020/p2-security-suite` | 1 |
| #622 | `onda-021/p2-integracoes` | 1 |
| #623 | `onda-021/p2-integracoes-preservacao` | 2 |
| #624 | `onda-021/p2-integracoes-transplante` | 4 |
| #625 | `onda-022/p2-privacidade` | 4 |
| #626 | `onda-022/pend135-whatsapp-consent` | 6 |
| #627 | `onda-023/p2-cobertura-preservacao` | 1 |
| #628 | `onda-029/pii-logs` | 1 |
| #629 | `onda-029/waivers` | 1 |
| #630 | `onda-029/waivers-preservacao` | 2 |
| #631 | `onda-033-docker-hardening` | 3 |
| #632 | `onda-034/t02-reativar-integrar-preservacao` | 1 |
| #633 | `onda-034/t06-testes-e2e-preservacao` | 1 |
| #634 | `onda-035/crm-cadencias` | 1 |
| #635 | `onda-035/dados-migracoes` | 1 |
| #636 | `onda-035/governanca-agents` | 2 |
| #637 | `onda-035/ia-voice-hub` | 1 |
| #638 | `onda-035/identidade-visual` | 1 |
| #639 | `onda-035/integracoes-email` | 1 |
| #640 | `onda-035/integracoes-p0` | 1 |
| #641 | `onda-035/misc-triagem` | 1 |
| #642 | `onda-035/mobile-pwa` | 1 |
| #643 | `onda-035/privacidade-whatsapp` | 1 |
| #644 | `onda-035/prospeccao-outbound` | 1 |
| #645 | `onda-035/saneamento-homologacao` | 1 |
| #646 | `onda-035/security-suite` | 1 |
| #647 | `onda-035/ux-produto` | 1 |
| #648 | `onda-037-catalogo-21-c1` | 1 |
| #649 | `onda-037/catalogo-21-c1-preservacao` | 1 |
| #650 | `onda-045/p0-seguranca` | 1 |
| #651 | `onda-046/context-lean-validators` | 9 |
| #652 | `onda003/t03-ci-fix` | 28 |
| #653 | `parallel_task_force_worktrees-preservacao` | 1 |
| #654 | `preservacao/bh-audit-a08` | 2 |
| #655 | `preservacao/onda-028-stash-d-e-a6cbe11` | 2 |
| #656 | `preservacao/preview-design-v2` | 1 |
| #657 | `reconstruct_ux_ui_system-preservacao` | 3 |
| #658 | `recuperacao/onda-consolidacao-20261124` | 8 |
