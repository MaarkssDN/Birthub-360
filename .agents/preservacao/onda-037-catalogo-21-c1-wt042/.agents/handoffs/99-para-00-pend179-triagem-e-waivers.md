# HANDOFF 99-VITO → 00 (ASTRA) — PEND-179 · Triagem GitHub Security + proposta de waivers (NÃO aplicados)

```
De: Agente 99 — Vito (AppSec/SAST/Secret Scanning)
Para: Agente 00 — Astra (Coordenador Global)
Data: 2026-11-30 · Onda: ONDA-045 · Missão: B360-AGENTE99-PEND179-20261130
Status: triagem concluída (read-only) — relatório completo em .agents/runs/20261130-agente99-pend179.md
Natureza: PROPÕE ações; não executa rotação, dismiss ou merge.
```

## 1. Resumo executivo

- **Secret scanning / code scanning estão DESABILITADOS** no repo privado atual (API 404/403). Os 10 secrets e ~137 code alerts não são reconsultáveis — triagem reconstruída de evidências (ONDA-3, ONDA-029-T02, git local).
- **1 segredo crítico confirmado:** `google_api_key` real em `agente-codigo-local/firebase-applet-config.json`, introduzido em `30385d46dc`, sanitizado p/ placeholder em `dac26ae32f`, mas **permanece no histórico público** → rotação GCP = ação humana urgente.
- **Grupo provável `.env.codespace` @`f0b25e3c3b`** (removido em `3362f8bfce`): múltiplas credenciais dev com formato real — prováveis maioria dos 10 alerts. Rotação item-a-item = ação humana (atenção a `CREDENTIALS_ENCRYPTION_KEY`/`PII_BLIND_INDEX_KEY`: se cifram dados persistidos, exigem re-cifragem — ver runbooks).
- **CodeQL crítico SSRF (`cnpj.ts`, #173/#174):** corrigido em `onda-029/security-alerts` (`8b9d3050a6`, aprovado 09 com ressalvas) mas **NÃO mergeado** — `origin/main` segue vulnerável. Prioridade de integração.
- **Remediação refém de working tree:** fixes ReDoS (`sanitizer.ts`, `zodSanitizer.ts`) e `insufficient-password-hash` (`apiKey.service.ts`) existem só como modificações não commitadas em `D:\Github\Birthub-360-worktrees\onda-029-security-alerts` — commitar ou descartar (decisão 00; risco de perda já apontado pelo 09).
- **Dependabot (verificado hoje via API):** 3 abertos — `effect` GHSA-7589-6fvf-x4pw high **residual apenas no `pnpm-lock.yaml`** (3.20.0; package-lock já tem 3.22.5) + 2× `@opentelemetry/instrumentation-http` medium dev-only (0.221.0 <0.222.0).

## 2. Plano de rotação recomendado (itens — NENHUM valor reproduzido)

| # | Item | Onde viveu | Ainda em HEAD? | Ação humana recomendada | Prazo sugerido |
|---|---|---|---|---|---|
| R1 | `google_api_key` (Google AI Studio / Firebase `gen-lang-client-0515701892`) | `agente-codigo-local/firebase-applet-config.json` @`30385d46dc` | Não (placeholder) | Revogar chave no GCP/AI Studio; se em uso, emitir nova e atualizar env/deploy; dismiss do alert após rotação | **Imediato (P0)** |
| R2 | `BETTER_AUTH_SECRET` (Codespace dev) | `.env.codespace` @`f0b25e3c3b` | Não | Rotacionar se reutilizado em qualquer ambiente | 7 dias |
| R3 | `CREDENTIALS_ENCRYPTION_KEY` (dev) | idem | Não | Rotacionar + avaliar re-cifragem de credenciais cifradas (`enc:v1`) — ver `docs/security/runbooks/ROTATE_CREDENTIALS_ENCRYPTION_KEY.md` | 7 dias |
| R4 | `PII_BLIND_INDEX_KEY` (dev) | idem | Não | Rotacionar — blind index de PII; re-indexação se dados persistidos | 7 dias |
| R5 | `DATABASE_URL`/`DIRECT_URL` (postgres c/ credencial) | idem | Não | Rotacionar senha do usuário de banco dev; confirmar que não é o banco de produção | 7 dias |
| R6 | `STORAGE_SECRET_ACCESS_KEY` / `MINIO_SECRET_KEY` | idem | Não | Rotacionar chaves MinIO/S3 dev | 7 dias |
| R7 | `MEILI_MASTER_KEY`, `LITELLM_KEY`, `LITELLM_MASTER_KEY` | idem | Não | Rotacionar se os serviços ainda existem | 7 dias |
| R8 | `BIRTHHUB360_WEBHOOK_SECRET` — confirmar valor de produção ≠ literal histórico (`9236028b`) | histórico | Código fail-closed | Verificação humana no painel Render (pendência herdada de 05/09) | 7 dias |
| R9 | Dependabot `pnpm-lock.yaml`: regenerar lock (`effect` 3.20.0→≥3.22.5; `@opentelemetry/instrumentation-http`→≥0.222.0) | lockfile em main | Sim | `pnpm install --lockfile-only` na main + bump otel nos 2 manifests | 7 dias |

## 3. Proposta de WAIVERS (falsos positivos / by-design) — DOCUMENTO, NÃO APLICADO

Formato conforme handoff 00→99 (PEND-178): justificativa + compensatório + prazo + parecer 09. **Nada foi dismissado no GitHub.** Cada item exige confirmação no painel (API indisponível) antes de efetivar.

| ID proposto | Alvo (regra/arquivo) | Justificativa | Compensatório | Prazo | Parecer 09 |
|---|---|---|---|---|---|
| W-179-01 | CodeQL `js/insecure-helmet-configuration` — `src/bootstrap/security.ts:123` | CSP desabilitado **somente** quando `NODE_ENV !== 'production'`; em produção há CSP explícita (linhas 132-160). FP por ausência de sensibilidade a ambiente. | Gate de deploy exige `NODE_ENV=production`; teste de boot em prod verifica headers CSP. | até 2027-02-28 ou reavaliação no próximo refactor do bootstrap | PENDENTE |
| W-179-02 | CodeQL `js/path-injection` — `scripts/capture-fase03-evidence.mjs:30,33`, `scripts/verify-pillar-cards.mjs:30,33` | Scripts manuais de evidência/auditoria local, nunca executados em runtime/CI produtivo; paths são argumentos do operador. | Não rodam em produção; sem superfície de ataque remota. | até 2027-02-28 | PENDENTE |
| W-179-03 | CodeQL `js/user-controlled-bypass` — subconjunto FP: `google.routes.ts:44` (OAuth `verifyState` presente/correto), guards de input (`!email \|\| !password`), middleware de API key legítimo | Padrões de validação/guarda, não bypass. **Excluir do waiver:** `integrations.routes.ts:353` (apiKey do body — médio real, handoff Squad 20). | Revisão manual linha-a-linha no painel antes de dismiss; manter alerta do `integrations.routes.ts`. | até 2027-01-31 | PENDENTE |
| W-179-04 | CodeQL `js/missing-rate-limiting` — apenas ocorrências em `tests/integration/*` e fixtures | Rotas de teste não existem em produção; FP de escopo. | Manter alertas das rotas reais (`prospecting/outbound/*`, `auth.routes`, `integrations.routes`) — esses viram handoff de correção, não waiver. | até 2027-01-31 | PENDENTE |
| W-179-05 | Secret alert(s) do painel que se confirmarem fixture/commit antigo sem uso (ex.: prováveis `whsec_*` ou valores de teste) | Fixture/valor de teste em commit histórico; sem credencial viva. | gitleaks CI + allowlists (`.gitleaks.toml`, `.gitleaksignore`) já ativos; push protection a reavaliar ao reativar scanning. | até reconciliação no painel | PENDENTE |
| W-179-06 | CodeQL `js/file-system-race` — `scripts/backup/run-backup-restore-drill.ts`, `scripts/architecture/verify-file-ownership.ts` | Scripts operacionais manuais; race em filesystem local de operador não é explorável remotamente. | Execução restrita a operador autorizado; sem endpoint. | até 2027-02-28 | PENDENTE |

**NÃO proponho waiver para:** os 2 SSRF de `cnpj.ts` (reais, fix pronto), `log-injection`, `system-prompt-injection`, `polynomial-redos`, `remote-property-injection`, `insufficient-password-hash`, `reflected-xss` iCal, `bad-tag-filter`, `insecure-randomness`, `missing-rate-limiting` em rotas reais — todos seguem como dívida de remediação via handoffs.

## 4. Decisões solicitadas ao Agente 00 / Orquestrador Humano

1. **ROTAÇÃO (humano, P0):** executar R1–R8 do plano acima; sem isso os secrets seguem comprometidos independentemente do repo privado.
2. **INTEGRAÇÃO:** merge de `onda-029/security-alerts` (SSRF cnpj) — única branch com correção de critical não mergeada; e commitar/descartar as fixes ReDoS+hash presas na worktree.
3. **LOCKFILES:** regenerar `pnpm-lock.yaml` na main (dependabot #118 high residual).
4. **SCANNING:** decidir se reativa temporariamente secret/code scanning para reconciliar os 147 alertas no painel (única fonte autoritativa restante) ou aceita gitleaks+Semgrep CI como compensação permanente.
5. **Parecer do Agente 09** sobre os waivers W-179-01..06 antes de qualquer dismiss no painel.

**Agente 99 — Vito** · 2026-11-30 · nenhum alerta fechado, nenhum segredo impresso, nenhuma rotação executada.
