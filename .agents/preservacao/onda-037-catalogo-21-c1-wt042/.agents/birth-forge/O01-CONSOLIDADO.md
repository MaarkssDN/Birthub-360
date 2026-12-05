# BF-O01 — CONSOLIDADO · Catálogo e inventário interno

**Missão:** B360-MISSAO-BIRTH-FORGE-001 · **Onda:** BF-O01 (Fase 0-1) · **Modo:** LEITURA
**Base:** `D:\Github\Birthub-360` @ branch `onda-037-catalogo-21-c1`, SHA `4a0c45071a92fa4abe3e960ae00a64c83369c59a` (origin/main local ref `1aaebb82bc`, sem fetch)
**Data:** 2026-12-04 · **Orquestrador:** Agente 00 (Astra)
**Gate:** pesquisa/leitura autorizada; F1–F5 NÃO concedidos; NO-GO global vigente.

> Este arquivo consolida os 5 relatórios de slot da BF-O01. Os relatórios integrais dos executores constam no histórico da sessão; este documento preserva os fatos, evidências e pendências acionáveis.

---

## 1. Slots executados e agentes reais

| Slot | Papel | Subagente (agent_id) | Veredito técnico |
|---|---|---|---|
| BF-O01-S01 | Catálogo original | `a8ce2008` | APROVADO_COM_RESSALVAS (fidelidade 100/100; SHA não recomputado à época — **recomputado pelo 00 em 2026-12-04: `ed17727a…e3738` CONFERE**) |
| BF-O01-S02 | Arquitetura e dependências | `f9dc3aa7` | Inventário entregue; ressalvas: greps com timeout, contagem exata de modelos Prisma pendente |
| BF-O01-S03 | Segurança e licença | `3425df3f` | Checklist + veto + mapa LGPD entregues; licença dos 100 NÃO verificada (escopo O02–O06) |
| BF-O01-S04 | Infra e FinOps | `84dcd928` | Inventário infra/TCO entregue; specs EC2 e custos NÃO verificados (fora do repo) |
| BF-O01-S05 | Governança de avaliação | `a4f2b72b` | Rubrica, vetos, destinações e controle 001–100 propostos |

**Observação de governança:** slots S01–S08 são papéis funcionais; os IDs reais dos executores não constam na MATRIZ_PROPRIEDADE para subagentes efêmeros — registrado como subagent_id para rastreabilidade. Nenhum slot escreveu no repo (modo LEITURA integralmente respeitado).

---

## 2. Catálogo fonte — fatos validados (S01)

- Fonte primária: `C:\Users\Marcelo\Desktop\birthhub360-top100-opensource.html` — **SHA-256 `ed17727a43d158730935e6dfee80b90a411e31fd863a2f6e0db61c51df4e3738` VERIFICADO** (recomputado pelo Agente 00 via Get-FileHash em 2026-12-04).
- Transcrição: `06_CATALOGO_100_FONTE.txt` (802 linhas). Fidelidade HTML↔TXT: **100/100 IDs, categorias, prioridades, licenças declaradas, esforços e squads — zero divergências de metadados**.
- Estrutura: 10 categorias × 10 IDs. Prioridades originais: **12 P0 / 40 P1 / 48 P2** (referência, não aprovação).
- **Ressalva T05:** o HTML contém 100 blocos `demo` com métricas/snippets **ilustrativos** (ausentes na TXT). Nenhum número do catálogo pode ser usado como benchmark.
- Licenças declaradas ≠ verificadas. Nenhuma SSPL/RSALv2 declarada.

### Licenças potencialmente restritivas (declarações do catálogo — verificar por versão)

| Nível | IDs | Licença declarada |
|---|---|---|
| Primário (atenção jurídica) | 15 Firecrawl, 24 Listmonk, 26 Stalwart, 31 Cal.com, 32 Documenso, 33 DocuSeal, 35 Formbricks, 36 Typebot, 37 Twenty, 38 Papermark, 39 Dub.co, 44 Windmill, 51 Lago, 53 Metabase, 74 ParadeDB, 86 OpenStatus | AGPL-3.0 (16) |
| Source-available/não-OSI | 41 n8n | Sustainable Use (proíbe oferecer automação como serviço a terceiros — relevante p/ SaaS multi-tenant) |
| Uso restrito | 43 Airbyte | ELv2/MIT |
| Converte p/ aberta | 75 Dragonfly | BSL-1.1 |
| Copyleft fraco (monitorar) | 09 Asterisk (GPL-2.0), 67 Semgrep (LGPL-2.1), 27 WAHA e 47 Convoy (MPL-2.0), 73 pgvector (PostgreSQL) | — |

---

## 3. Inventário interno — estado real do BIRTHUB 360 (S02)

### Stack
Monolito full-stack TypeScript ESM — `server.ts` (Express 5 + Sentry) + `worker.ts` (BullMQ) + frontend Vite/React 19. Prisma 7.10 + Postgres (Oracle Cloud remoto em produção/dev; pgvector/pgvector:pg17 local opt-in :5434). BullMQ ~40 arquivos em `src/lib/queue/**` (workers, outbox, DLQ, idempotência, locks). RxDB+Dexie offline-first. Capacitor android/ios. Subprojetos: `agente-codigo-local/`, `landing/`, `chrome-extension/`.

### Mapa capacidade × status (evidência arquivo:linha no relatório S02)

| Capacidade | Status |
|---|---|
| Postgres+pgvector, Redis+BullMQ, Meilisearch, LiteLLM, Ollama, Langfuse, OTel/Grafana stack, Sentry, PostHog | IMPLEMENTADA |
| Qdrant | IMPLEMENTADA — **dual-store pgvector+Qdrant = redundância a avaliar** |
| WhatsApp Baileys | IMPLEMENTADA (unofficial; risco de ban documentado; ADR-008) |
| WhatsApp Meta Cloud API oficial | LACUNA (NÃO VERIFICADO exaustivamente) |
| 3CX | IMPLEMENTADA |
| Chatwoot | infra opt-in em compose; inbox nativo NÃO VERIFICADO |
| Voz/STT/TTS neural | **PARCIAL — lacuna real**: Twilio TwiML OK; `transcription.service.ts` é só máscara de PII (sem cliente STT); ElevenLabs dep sem `<Play>` implementado; faster-whisper/kokoro só em compose, sem cliente HTTP |
| LiveKit | container em services.yml; `webrtc-channel.service.ts` existe; SDK `livekit-server-sdk` ausente — integração efetiva NÃO VERIFICADA |
| Temporal | containers provisionados (2 overlays, duplicata); **zero `@temporalio` em deps, zero uso em src** — INFRA PROVISIONADA/CÓDIGO AUSENTE |
| n8n | container + `N8nWebhookDispatcher` outbound apenas — PARCIAL |
| Feature flags | sistema próprio (`FeatureFlag`, `src/features/feature-flags/`) — NÃO é OpenFeature/Unleash |
| Promptfoo | `tests/evals/promptfoo.config.yaml` + golden dataset + script `eval:golden`, mas **binário não instalado** (provável venv `.venv-opensource`) — PARCIAL |
| Schemathesis/OpenAPI, k6, Playwright/Vitest, Testcontainers, OWASP ZAP/Trivy/Semgrep/CodeQL/SonarQube/Gitleaks/Dependabot/SBOM | IMPLEMENTADA (gates CI maduros) |
| Agentes/skills | `src/lib/agents/*` + `features/job-roles/*` + >100 SKILL.md — IMPLEMENTADO |
| MCPs | **AUSENTE** — nenhum `.mcp.json`/config encontrado |
| Socket.io | declarado em deps, **sem uso encontrado** — provável dependência morta |
| Stripe/Omie/Slack/Google/Bitrix/Email | IMPLEMENTADA (integrações do produto) |
| Offline-first mobile (RxDB) | IMPLEMENTADA (base; profundidade NÃO VERIFICADA) |
| BI/dashboards | IMPLEMENTADA in-app (echarts/recharts) + Superset opt-in |
| SSO/IdP | better-auth próprio; Casdoor opt-in não integrado — PARCIAL |
| Gate de licença no CI | **AUSENTE** — lacuna (S03) |

### Git/BIRTH ZERO (delegado)
Inventário canônico BZ: 227 worktrees (224 em disco), 366 branches locais, 477 refs remotas, 1 stash. Branches de integração não promovidas: `integracao/onda-8`, `integracao/onda-3-dem20261123`, `integracao/consolidacao-dem20261123-candidato`; 7 branches `onda-036/saneado-*` aguardando decisão. Confronto detalhado branch×tecnologia = escopo BZ-O02+.

---

## 4. Segurança, licença e LGPD — contexto dos pesquisadores (S03)

- Gates existentes: SBOM CycloneDX, Trivy, Semgrep, CodeQL, Dependabot, Gitleaks, Schemathesis/oasdiff drift. **Sem gate de conformidade de licenças** — pré-requisito p/ F1.
- Bloqueadores ativos: C-03 (repo público + secret scanning off), C-04 (Docker API 2375 sem TLS), C-05 (waivers Trivy vencidos), RES-045-02 (4 alertas Dependabot), RES-045-03 (Code/Secret Scanning 403 + rotações pendentes).
- LGPD implementado: opt-out fail-closed (`optOutService.ts`), consentimento IA externo fail-closed (`aiPiiConsent.service.ts` + env `AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS`), PII AES-256-GCM (`piiFields.ts`), blind index HMAC, eliminação/portabilidade de titular (`dataSubjectErasure/Portability`), RLS FORCE + `tenant-prisma.ts`, cadeia de consentimento append-only.
- **Gaps LGPD reais:** canal público DSR ausente; verificação de identidade do titular ausente; `landingLeadRetention.worker.ts` e endpoint `POST /api/public/demo-leads` com existência NÃO CONFIRMADA.
- Divergências documentais: B-04 cita `infrastructure/secrets/vault.ts` (inexistente — real é `src/lib/crypto/secretFields.ts`); `docs/compliance/COMPLIANCE_MATRIX.md` marcado DOC-001 obsoleto — não usar como evidência.

### Vetos (prevalecem sobre score — detalhe em PACK-PESQUISA.md)
V-SEC, V-LIC, V-CMP, V-TEC, V-DEP, V-GOV, V-OPS. AGPL-3.0 em serviço de rede multi-tenant = VETO-DURA presumido; "Sustainable Use" n8n = VETO-DURA presumido; licença declarada ≠ SPDX verificada = VETO-CONDICIONAL.

---

## 5. Infra e FinOps (S04)

- **Produção:** AWS EC2 `3.143.251.44` (ubuntu), `/home/ubuntu/birthhub-360`, container `birthhub-app` :3024. Deploy manual `deploy-ec2.sh/.ps1` (scp+ssh+restart). **Sem backup automático** (workflow removido PR #181) — risco P0 transversal.
- Containers prod: app, postgres (`maarkss/postgres-intelligence:16`), redis, meilisearch, minio, litellm, ollama, qdrant. **PG dev=17 vs prod=16 — divergência.**
- Dev: Windows 11 + Docker Desktop; C: 52GB / D: 226GB livres; containers healthy (postgres, redis, meilisearch, minio, litellm, ollama).
- **GPU: nenhuma.** Ollama GPU comentado; STT/TTS images `-cpu`. Estimativa: tudo CPU; Ollama models ~30-40GB disco; app image pesada (~1,5-2,5GB RAM estimada).
- Helm chart existe (replicaCount 2, HPA, limits) mas k8s/argocd **arquivados** (ADR-011) — IaC não-ativo.
- 28 workflows CI, todos ubuntu-latest (+macos-latest iOS). Nenhum deploy automático ativo.
- Custos: **nenhum Terraform/FinOps/billing doc**; EC2 type/custo NÃO documentado; Stripe é integração do produto (não billing da plataforma); entitlements STARTER/PRO/ENTERPRISE em `src/features/billing/entitlements/checker.ts`.
- Framework TCO proposto por S04: `TCO = C_infra + C_egress + C_servicos + C_operacao − C_economizado`; classes de esforço (SaaS / library / self-host leve/médio/pesado / GPU-bound); benchmark só em POC isolada F2 com baseline atual.
- Flags fail-closed: `ENABLE_QUEUES`, `ENABLE_SEARCH`, `EMBEDDED_WORKERS`, `PROSPECTING_PROVIDER_MODE=free`, etc. `prepare-integration-env.js` trava testes (NODE_ENV=test, banco `*_test`, bloqueio hosts prod).
- Restrições: `host.docker.internal` precisa `extra_hosts: host-gateway` em Linux; CI só bash; sem TLS MinIO local; rollback não desfaz migration.

---

## 6. Governança de avaliação (S05) — adotada como referência

- **Rubrica:** 9 critérios com pesos fixos (benefício 20, compatibilidade 15, segurança/LGPD 15, custo 10, licença 10, maturidade 10, integração 10, desempenho 5, não-redundância 5). Cada critério 0–100 com evidência mínima; `NÃO VERIFICADO` não é zero nem aprovação → score `PROVISÓRIO` (renormalizar pesos) até cobertura mínima.
- **Score final só quando** segurança/LGPD, licença, compatibilidade e integração estiverem VERIFICADO ou PARCIAL com risco aceito. `NÃO VERIFICADO` nesses → máx. EXPERIMENTAR/MONITORAR.
- **Faixas:** 90+ máxima · 75–89 forte · 60–74 experimentar · 40–59 monitorar/referência · <40 não recomendar. **Recalibração P0–P4:** P0=score≥90 sem veto; P1=75–89 ou P0 c/ dependência; P2=60–74; P3=40–59; P4=<40/veto/redundante.
- **17 classificações:** JÁ IMPLEMENTADA, PARCIALMENTE IMPLEMENTADA, REUTILIZAR, APRIMORAR, COMPLEMENTAR, INTEGRAR, SUBSTITUIR, EXTRAIR, REFERÊNCIA, EXPERIMENTAR, HOMOLOGAR (recomendação), MONITORAR, REDUNDANTE, INCOMPATÍVEL, DESCARTAR, BLOQUEADA, NÃO VERIFICADA.
- **Mapa de dependências** (hipóteses a validar em O02–O06): LiveKit Agents orquestra STT/TTS; WhisperX→Faster-Whisper; Piper≈Kokoro; Jambonz≈Asterisk; Pipecat≈LiveKit Agents; Docling→RAG; Presidio+Fides complementares; Promptfoo+Ragas complementares; Crawl4AI≈Firecrawl; Evolution≈WAHA; Documenso≈DocuSeal; Formbricks×Typebot (sobreposição parcial); n8n≈Activepieces (n8n com veto provável); Airbyte≈dlt; Windmill≈Trigger.dev vs Temporal/BullMQ; Svix+Convoy webhooks; Lago≈Kill Bill; OpenMeter→billing; Metabase≈Superset≈Lightdash (escolher 1); Cube semantic layer; dbt→Lightdash; OpenFGA≈Cerbos, OPA coexist; Coraza→Traefik/Caddy; Dragonfly≈Valkey≈Redis; Unleash≈Flagsmith vs flags próprios; SigNoz vs stack Grafana; GlitchTip≈Sentry; Chaos Mesh≈Toxiproxy; ArgoCD≈Coolify (ambos dependem de K8s/alternativa); UI IDs 95–100 → ownership AURORA/Squad 30.

---

## 7. Cobertura e pendências

- **Cobertura:** 100/100 IDs mapeados para slots BF-O02-S01…BF-O06-S08 (ver `CONTROLE-100.md`). Fichas: 0/100 → em pesquisa.
- **Pendências informacionais (não bloqueiam pesquisa):** specs/custo da EC2; contagem exata de modelos Prisma; confirmação `landingLeadRetention.worker.ts` e `POST /api/public/demo-leads`; existência de Terraform (`.tf`); uso real de socket.io; integração efetiva LiveKit SDK; reconciliação de locks ONDA-037/044-RETOMADA (domínio BIRTH ZERO).
- **Próximo passo:** BF-O02–BF-O06 em modo LEITURA (pesquisa web + confronto repo) → BF-O07 síntese → gate F1 (seleção) → decisão humana.
- **Auditoria:** handoffs consolidados aqui serão submetidos ao Agente 09 (Silas) para parecer independente antes do gate F1.

## 8. Handoff BF-O01 (consolidado)

- **Missão/onda:** B360-MISSAO-BIRTH-FORGE-001 / BF-O01 · **Modo:** LEITURA integral · **Mutações:** nenhuma.
- **Entregáveis:** este consolidado + `CONTROLE-100.md` + `PACK-PESQUISA.md` + `PRE-SESSION-20261204.md` em `.agents/birth-forge/`.
- **Fontes:** pacote `BIRTHUB360_BIRTH_FORGE_PROMPTS` (manifesto 120 OK/0 BAD), HTML fonte SHA-verificado, repo `D:\Github\Birthub-360` @ `4a0c45071a92`.
- **Riscos:** 16 AGPL + n8n Sustainable Use + Airbyte ELv2 + Dragonfly BSL declarados → veto jurídico provável em SaaS; sem gate de licença no CI; sem backup de produção; pipeline STT/TTS neural = lacuna real; Temporal/n8n infra sem código.
- **Veredito técnico (não aprovação):** BF-O01 concluída com êxito; insumos prontos para despacho de BF-O02–BF-O06. Submetido a Silas para auditoria independente.
