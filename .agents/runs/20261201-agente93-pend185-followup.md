# RUN — AGENTE 93 · MAX · PEND-185 FOLLOW-UP (01/12/2026)

- MISSÃO_ID: B360-AGENTE93-PEND185-FOLLOWUP-20261201
- Agente: 93 — Max (Squad 90 · Containers e Builds Docker)
- Base: `25f1c4cfa9` · Branch: `onda-016/pend185-compose-secrets`
- Worktree: `D:\Github\Birthub-360-worktrees\onda-016-pend185`
- Lock: `.agents/MISSAO_ATIVA-AGENTE-93-20261201-PEND185-FOLLOWUP.md` (repo principal, ENCERRADA)
- Origem: reauditoria do Agente 09 (Silas) sobre PEND-185 — 2 ressalvas.

## Item 1 — `.trivyignore.yaml` com `expired_at: 2026-11-30` VENCIDO

**Decisão: NÃO renovei — verifiquei e os CVEs waivados estão RESOLVIDOS; as entradas expiradas
foram REMOVIDAS** (renovar waiver de CVE já corrigido seria fail-open desnecessário e contraria o
precedente do próprio arquivo — ver Histórico 2026-09-11, que fecha waivers confirmados resolvidos).

Evidência da reavaliação (versões resolvidas nos lockfiles escaneados pelos gates):

| Waiver (expired_at 2026-11-30) | Versão atual | Status |
|---|---|---|
| `GHSA-ggr8-5vv4-36mx` / `CVE-2026-40345` (deepmerge-ts <8.0.0) | `deepmerge-ts@8.0.2` em todos os lockfiles | RESOLVIDO |
| `GHSA-44JH-23M7-HPCF`, `GHSA-R4XP-PRCW-77QF`, `GHSA-965C-763C-88JM` (better-auth) | `better-auth@1.7.14`; ausente do `npm audit` | RESOLVIDO |
| `GHSA-CG2G/MRV2/C6GR` ×2 (dompurify) | `dompurify@3.4.17`; ausente do `npm audit` | RESOLVIDO |
| `GHSA-Q2HR/QHR7/6J4F/G57G/V53P` ×2 (brace-expansion) | `2.1.7`/`5.0.13`; ausente do `npm audit` | RESOLVIDO |
| `GHSA-PRGH/7X8W` ×2 (nodemailer) | `nodemailer@10.2.1`; ausente do `npm audit` | RESOLVIDO |
| `CVE-2026-93749` (source-map-js) | `1.2.2` em todos os lockfiles | RESOLVIDO |
| `CVE-2026-84961`/`CVE-2026-19534`, `GHSA-xjj6/4qv8/f72v` (undici) | `6.29.1`/`7.30.1`/`7.30.2`/`8.12.3` — as "versões corrigidas" já documentadas no waiver | RESOLVIDO |
| `GHSA-qxg6-89mg-rqv8`, `GHSA-xp26-3454-mjgp` (@vitest/mocker) | `4.1.12`; ausente do `npm audit` | RESOLVIDO |
| `CVE-2026-116795` (re2js, agente-codigo-local) | `re2js@2.9.1` >= 2.8.7 (fix upstream confirmado via GHSA-gg6h-894w-4m9c) | RESOLVIDO |

Verificação executada: `npm audit --audit-level=high --json` no HEAD → **nenhum** dos pacotes
waivados aparece (só achados novos não relacionados: `cross-spawn` critical, `engine.io`/`react-router`
high — todos `fixAvailable`, fora do escopo deste follow-up). Versões conferidas via
`package-lock.json` (raiz — único lockfile copiado para a imagem Docker, `Dockerfile:22`),
`agente-codigo-local/package-lock.json` e `landing/package-lock.json`; `pnpm-lock.yaml`/`bun.lock`
estão em `skip-files` do gate de PR (`security-trivy.yml:65`).

**Mantido:** as 3 entradas `picomatch` (`GHSA-FC5Q-39XC-VJPF`, `GHSA-fc5q-39xc-vjpf`,
`CVE-2026-112366`) com `expired_at: 2026-12-17` — `picomatch@4.0.7` ainda é a última release
upstream (<=4.0.7 vulnerável, sem patch), waiver ativo em AUDIT_WAIVERS.md até 2026-12-17.
`.trivyignore.yaml` ficou com 3 entradas, YAML validado via `yaml.safe_load`.

**Alternativa documentada (não aplicada):** se o revisor preferir manter os IDs waivados "por
via das dúvidas", a alternativa correta seria renovar `expired_at` — mas isso exige atualização
sincronizada das datas de reavaliação em `docs/security/AUDIT_WAIVERS.md` (fonte de verdade) e
aprovação do dono do waiver (Agente 00/Agente 15), o que não é decisão do Agente 93. A remoção é
fail-closed: se o Trivy ainda reportar algum desses IDs, o gate falha visivelmente e o waiver pode
ser reintroduzido com justificativa.

**Pendência registrada (handoff):** as entradas correspondentes em "## Waivers ativos" de
`docs/security/AUDIT_WAIVERS.md` e os espelhos em `allow-ghsas`
(`.github/workflows/dependency-review.yml`, `ci.yml`) estão obsoletos — fechamento formal fica
com o dono (Agente 00/Agente 08). Registrei entrada de Histórico em AUDIT_WAIVERS.md documentando
a evidência (docs/ pertence ao Agente 08; alteração factual de trilha de auditoria).

## Item 2 — `MEILI_MASTER_KEY:-birthhub_meili_master_key` residual

**Decisão: convertido para fail-closed** `${MEILI_MASTER_KEY:?defina MEILI_MASTER_KEY no .env}`
(`docker-compose.yml:33`), consistente com `MINIO_ROOT_PASSWORD:?` e `LITELLM_MASTER_KEY:?` no
mesmo arquivo. Justificativa para NÃO manter o default dev-local: o relatório anterior o
justificava como "dev local documentado", mas o critério do revisor é estrito e a variável já é
exigida pelo `.env.example` (`MEILI_MASTER_KEY=` vazio, linha 379) — ou seja, o contrato de
configuração já assumia que o dev define a chave; o default embutido era apenas conveniência
insegura residual. Comentário de decisão explícito adicionado no YAML.

## Evidências de verificação

- `MINIO_ROOT_PASSWORD=x LITELLM_MASTER_KEY=x MEILI_MASTER_KEY=x docker compose config --quiet`
  → `COMPOSE_CONFIG_OK` (exit 0).
- Sem as vars → erro fail-closed esperado nos 4 pontos `:?` (comportamento pretendido).
- `python yaml.safe_load` em `.trivyignore.yaml` → OK, 3 vulnerabilities.
- `git diff --check` limpo.

## Commits

- `fix(docker/trivy): remove waivers Trivy expirados já resolvidos + MEILI_MASTER_KEY fail-closed (PEND-185 follow-up)` — `.trivyignore.yaml`, `docker-compose.yml`, `docs/security/AUDIT_WAIVERS.md`.
- `docs(agente-93): run report PEND-185 follow-up` — este arquivo.

## Pendências / handoffs

1. Fechamento formal das entradas obsoletas em "## Waivers ativos"/`allow-ghsas` → Agente 00/08.
2. `npm audit` atual mostra `cross-spawn` critical + `engine.io`/`react-router` high com fix
   disponível — fora do escopo PEND-185, mas recomendo abertura de pendência de dependências.
3. Merge = decisão humana (sem push/merge nesta missão).
