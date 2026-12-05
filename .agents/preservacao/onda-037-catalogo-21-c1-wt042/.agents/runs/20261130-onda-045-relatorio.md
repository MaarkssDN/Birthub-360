# ONDA-045 — Remediação P0 de Segurança — Relatório (2026-11-30)

Executor: Agente 00 (pacote de homologação `HOMOLOGACAO-BIRTHUB-360-20261130`, passo 3/6).
Base: `ae395c348e`. Lock: `.agents/MISSAO_ATIVA-ONDA-045.md`.

## T1 — PEND-180: PII em claro em `AuditLog.details` e DLQ

**Status: IMPLEMENTADO (commits já existentes, verificados nesta sessão).**

A implementação já estava commitada na branch `onda-045/pend180-pii-auditlog-dlq`
(worktree `D:\Github\Birthub-360-worktrees\onda-045-pend180`, limpa, com node_modules):

- `64706eb370` fix(lgpd): ONDA-029-T03 sanitizar PII em AuditLog.details e DLQ
- `35382321d9` fix(lgpd): PEND-180 — sanitizar PII em instâncias de classe no auditSanitizer

O que foi verificado no diff:

- `src/lib/security/auditSanitizer.ts` (novo): choke point único que redacta chaves de
  credencial (`AUDIT_SENSITIVE_KEY`) e aplica `maskPiiInText` (CPF/CNPJ/e-mail/telefone →
  máscara irreversível) em todo string; trata instâncias de classe via JSON round-trip
  antes de sanitizar (corrige o vazamento de campos enumeráveis de modelos Prisma).
- `src/lib/audit/audit.service.ts`: `beforeState`/`afterState` passam por
  `sanitizeAuditPayload` antes de `JSON.stringify` → `AuditLog.details`.
- `src/lib/queue/deadLetter.ts`: `sanitize()` aplica `maskPiiInText` em strings e
  `sanitizeError()` mascara PII no texto final do erro.
- Reutiliza o sanitizador server-side existente `src/lib/security/piiMask.ts` — nenhum
  sanitizador duplicado criado.
- Testes novos: `src/lib/audit/__tests__/audit.unit.test.ts` (+58),
  `tests/unit/lib/security/auditSanitizer.test.ts` (+106),
  `tests/unit/lib/queue/deadLetter.test.ts` (+27).

**Testes executados nesta sessão (worktree pend180):**

| Arquivo | Resultado |
|---|---|
| `src/lib/audit/__tests__/audit.unit.test.ts` | 6/6 passaram |
| `tests/unit/lib/security/auditSanitizer.test.ts` | 6/6 passaram (pool=threads) |
| `tests/unit/lib/queue/deadLetter.test.ts` | worker vitest não subiu (timeout de ambiente — máquina com ~160 worktrees, disco ~98%); não é falha de teste. Reexecutar quando a carga baixar. |

**Gates pendentes (ambiente):** `npx tsc --noEmit`, `npm run lint`, `npm run format:check`
não rodaram — vitest já consumiu >20 min por arquivo e o worktree `onda-045-p0` ainda não
tem `node_modules` (`npm ci` pendente, disco quase cheio). Recomenda-se rodar os gates
antes do merge da branch.

## T2 — PEND-178: Revisão dos waivers `.trivyignore.yaml` (vencidos 30/11)

**Status: REVISADO + commit de saneamento.**

Commit: `c6edaf20cc` na branch `onda-045/p0-seguranca`
(worktree `D:\Github\Birthub-360-worktrees\onda-045-p0`).
Arquivos: `.trivyignore.yaml`, `docs/security/AUDIT_WAIVERS.md` (changelog espelhado).

Dos 40 IDs de waiver, **10 removidos** — todos com evidência de correção já aplicada:
a própria statement declarava "manifesto já atualizado" e a versão segura foi confirmada
nos lockfiles (raiz e `agente-codigo-local`):

| IDs removidos | Pacote | Versão instalada | Critério |
|---|---|---|---|
| GHSA-ggr8-5vv4-36mx, CVE-2026-40345 | deepmerge-ts | 8.0.2 (advisory <8.0.0) | lockfile raiz |
| CVE-2026-93749 | source-map-js | 1.2.2 | lockfile raiz |
| CVE-2026-84961, CVE-2026-19534 | undici | 6.29.1 / 7.30.x / 8.12.3 | lockfile raiz |
| GHSA-xjj6-f33q-929c, GHSA-4qv8-2p9j-2685, GHSA-f72v-6w45-q472 | undici (lockfile sec.) | ausente de `agente-codigo-local/package-lock.json` | lockfile sec. |
| GHSA-qxg6-89mg-rqv8, GHSA-xp26-3454-mjgp | @vitest/mocker | ausente de `agente-codigo-local/package-lock.json` | lockfile sec. |

**30 waivers mantidos** — `expired_at: 2026-11-30` (vencem hoje, fail-closed automático
faz o Trivy voltar a reportar; renovação é decisão do dono, não do executor):

- better-auth (4 IDs), dompurify (6 IDs), brace-expansion (12 IDs), nodemailer (4 IDs):
  versões instaladas (1.7.14 / 3.4.17 / 2.1.7+5.0.13 / 10.2.1) não puderam ser
  confrontadas com o range corrigido de cada advisory sem a base do Trivy — **não
  removidos por precaução**; se o Trivy confirmar que já estão corrigidos, remover na
  próxima revisão.
- `CVE-2026-116795` (re2js 2.9.1, lockfile secundário, não instalado em produção):
  versão corrigida não confirmada — mantido até vencer.
- picomatch (3 IDs, `expired_at: 2026-12-17`): sem patch upstream — **vencimento futuro,
  waiver ainda válido**.

**Nota:** `trivy` CLI não está instalado no ambiente; a revisão usou os lockfiles +
`npm audit` (7 achados atuais: cross-spawn critical, engine.io high, react-router×3,
glob, @opentelemetry/instrumentation-http — nenhum corresponde aos pacotes waivados;
maioria com `fixAvailable: true`, exceto OTel que exige bump major). O gate Trivy de PR
vai falhar hoje nos 27 advisories mantidos até o dono renovar ou remover — comportamento
fail-closed intencional do arquivo.

## T3 — PEND-179: GitHub Security alerts

**Status: LEVANTAMENTO FEITO; nenhuma correção cirúrgica aplicada.**

- `gh api .../code-scanning/alerts` → **403: code scanning não habilitado** no repo —
  não há alertas SSRF do GitHub CodeQL para tratar.
- `gh api .../dependabot/alerts?state=open` → **4 alertas abertos**:
  - #119 medium — react-router: XSS via escapeHtml em meta refresh (`GHSA-mjj8-rxh9-q8f5`)
  - #118 high — effect: ReDoS em Schema.TemplateLiteral
  - #112/#111 medium — @opentelemetry/instrumentation-http: inserção de info sensível em log
  - Lista priorizada para o dono; correções dependem de bumps de dependência (react-router
    tem `fixAvailable` no npm audit; OTel exige major).
- **SSRF em `cnpj.ts`: não aplicável.** `src/lib/cnpj.ts` é validação/normalização pura de
  string — não contém `fetch`/rede. A superfície de fetch de CNPJ vive em
  `src/features/prospecting/services/` e já passa por `fetchWithProviderRetry` →
  `fetchWithTimeout(input, init, timeoutMs, allowedHosts)` com **allowlist de hosts**
  (`src/lib/enrichment/providerFetch.ts`, `src/lib/http.ts`) — mitigação SSRF já existente.
  Não há correção cirúrgica a fazer; se o alerta original apontava outro arquivo, abrir
  handoff com a localização exata.

## SHAs para o Agente 09 (Silas)

| Tarefa | Branch | SHA(s) |
|---|---|---|
| T1 PEND-180 PII | `onda-045/pend180-pii-auditlog-dlq` | `64706eb370`, `35382321d9` |
| T2 PEND-178 waivers | `onda-045/p0-seguranca` | `c6edaf20cc` |
| T3 PEND-179 alerts | — | sem commit (levantamento; ver seção acima) |

## Pendências / ressalvas honestas

1. `deadLetter.test.ts` e os gates `tsc`/`lint`/`format:check` não executados por limitação
   de ambiente (disco ~98%, ~160 worktrees, workers vitest estourando timeout). Necessário
   antes do merge.
2. 27 waivers Trivy expiram hoje sem renovação — decisão do dono (Vito/99) pendente.
3. `docs/security/AUDIT_WAIVERS.md` seção "Waivers ativos" ainda descreve os 10 IDs
   removidos como ativos em trechos antigos do corpo; o changelog registra a remoção,
   mas uma revisão editorial da seção ativa fica para o dono do documento (Agente 08).

## Adendo de Governança — 2026-12-01 (Formalização de Pendências Residuais e Reavaliação LF/CRLF)

- Registro estruturado das 4 pendências residuais obrigatórias (waivers vencidos, alertas Dependabot, indisponibilidade do Code Scanning e teste `deadLetter.test.ts` pendente por timeout ambiental), com responsáveis e critérios objetivos de resolução: **`.agents/runs/20261201-onda-045-pendencias-residuais.md`** (`RES-045-01` a `RES-045-04`).
- Follow-up de T1 (`PEND-180`): `onda-045/pend180-pii-auditlog-dlq` avançou para `5e1c374a4e3dd3748d47197e872ccf72b1f5f071` (`APROVADO_COM_RESSALVAS` na leva 3). Evidência empírica de blob LF (`CR=0`) e equivalência CI (`biome 2.5.14 --line-ending=lf` → `EXIT 0` em `5e1c374a4e`, `EXIT 1` real na L77 em `35382321d9`) encaminhada ao Agente 09 em `.agents/handoffs/00-para-09-reavaliacao-crlf-blob-lf-onda045-20261201.md`.
- **NO-GO global mantido.** Nenhuma branch da ONDA-045 publicada ou mergeada.
