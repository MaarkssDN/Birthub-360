# BF-O07 — CONSOLIDADO EXECUTIVO · Síntese transversal, roadmap e arquitetura

**Missão:** B360-MISSAO-BIRTH-FORGE-001 · **Onda:** BF-O07 (Fases 3–8) · **Slot funcional:** BF-O07-S08
**Executor:** subagente funcional BF-O07-S08 — Roadmap e arquitetura + HTML executivo. ID real de matriz a confirmar pelo Agente 00.
**Modo:** LEITURA integral + artefatos documentais autorizados. Zero instalação, zero alteração de código, zero git mutante, zero POC, zero tráfego real.
**Base verificada:** `D:\Github\Birthub-360` @ branch `onda-037-catalogo-21-c1`, SHA `4a0c45071a92fa4abe3e960ae00a64c83369c59a` (`git rev-parse HEAD` executado nesta sessão).
**Data:** sessão atual · **Gate:** NO-GO global vigente; **F1–F5 NÃO concedidos**.
**Fontes:** `PACK-PESQUISA.md`, `O01-CONSOLIDADO.md`, `CONTROLE-100.md`, sínteses `reports/BF-O07-S01..S07.md`, catálogo fonte `06_CATALOGO_100_FONTE.txt`, protocolos e lock `MISSAO_ATIVA-BIRTH-FORGE.md`.
**Aviso de integridade:** ~10 relatórios BF-O02..O06 estão sendo restaurados/corrompidos na persistência; para esses IDs esta consolidação usa `CONTROLE-100.md` + sínteses O07 como fonte, conforme instrução do slot.

> **REGRA GLOBAL DESTE DOCUMENTO:** todos os scores, classes, prioridades, licenças e recomendações são **PROVISÓRIOS**. Nada aqui é aprovação, homologação, autorização de POC ou permissão de implementação/deploy.

---

## T01 — PREFLIGHT

| Item | Resultado |
|---|---|
| Slot/gate | BF-O07-S08 confirmado pelo prompt; gate "todas as 100 fichas entregues" satisfeito em `CONTROLE-100.md` (100/100 ENTREGUE). |
| Modo | LEITURA + relatório documental. Respeitado: nenhum código, lockfile, dependência, branch, commit, push, deploy, POC ou tráfego real. |
| Ownership | Nenhum arquivo de produto alterado. Escrita apenas em `.agents/birth-forge/O07-CONSOLIDADO.md` e `.agents/birth-forge/birthforge-relatorio-mestre.html` (destino documental autorizado pela missão). |
| Baseline | SHA acima confirmado por `git rev-parse HEAD`; branch `onda-037-catalogo-21-c1`. Worktree suja preexistente não tocada. |
| Fontes obrigatórias | Slot lido integralmente; PACK, O01, CONTROLE-100, sete sínteses O07, catálogo de 100 IDs e protocolos lidos. |
| Conflitos | Nenhum. Leitura apenas; sem operação Git mutante. |
| Limitações | Relatórios individuais de pesquisa parcialmente corrompidos/truncados; scores com critérios NÃO VERIFICADO permanecem PROVISÓRIOS; benchmarks não executados; specs/custo real da EC2 NÃO VERIFICADOS. |

---

## T02 — AUDITORIA DO ESCOPO E CRITÉRIOS

### Estado real do repo que condiciona a arquitetura

Fatos consolidados por O01/O07 e revalidados pelas sínteses:

- Stack: Express 5 + BullMQ + Prisma 7 + Postgres + Redis + Meilisearch + MinIO + LiteLLM + Ollama + Qdrant + Langfuse + OTel/Grafana; React 19/Vite/Tailwind 4/Capacitor.
- Produção documentada: AWS EC2 `3.143.251.44`, deploy manual `deploy-ec2.sh/.ps1`, containers app/postgres/redis/meilisearch/minio/litellm/ollama/qdrant; **sem backup automático** documentado.
- GPU: **nenhuma evidenciada**. Todo candidato GPU-bound é V-TEC no contexto atual.
- K8s/Argo CD/Chaos Mesh/CNPG: **arquivados por decisão humana ADR-011** — candidatos dependentes são INCOMPATÍVEIS.
- Implementado/parcial importante: pgvector, Qdrant com 1 consumidor real, Meilisearch, BullMQ/outbox/DLQ, opt-out LGPD, DSR público, gates CI (Gitleaks/Trivy/Semgrep/Sonar/CodeQL/SBOM/Schemathesis/k6/Playwright), feature flags próprias fail-closed, Uptime Kuma provisionado, Superset provisionado sem consumo, Infisical opt-in, Casdoor provisionado sem uso.
- Lacunas reais: STT/TTS neural sem cliente local completo, PDF mockado, webhooks de saída fragmentados, push mobile ausente, opt-in WhatsApp ausente, Meta Cloud API stub, E2E de e-mail ausente, breaking-change semântico OpenAPI ausente, mutation testing ausente, injeção de falha de rede ausente, status page/monitor externo ausente.
- Código dormente/bug fora de escopo: `crawlee` importado sem dependência declarada; `src/features/temporal-workers/*` importa `@temporalio/*` ausente do `package.json`; `entitlements/checker.ts` sem consumidor encontrado; `csv.parser.ts` órfão; socket.io provavelmente morto.

### Critérios de sucesso verificáveis desta síntese

1. Cobertura 100/100 IDs com score, classe, prioridade recalibrada, licença, status, dependências e evidência.
2. Nenhuma recomendação trata métrica do catálogo HTML como benchmark.
3. Vetos V-SEC/V-LIC/V-CMP/V-TEC/V-DEP/V-GOV/V-OPS prevalecem sobre score.
4. Toda POC F2 proposta tem critério objetivo de aceite e rollback.
5. Arquitetura proposta não amplia serviços sem benefício comprovado e respeita ownership AURORA/NEXUS/BIRTH ZERO/Tess.
6. HTML executivo standalone contém os 100 IDs filtráveis e nota PROVISÓRIA/GATE HUMANO.

---

## T03 — MAPA DE INTEROPERABILIDADE, ARQUITETURA E CUSTOS

### 3.1 Arquitetura atual (síntese)

```text
Browsers / Capacitor mobile
        │
        ▼
React 19 + Vite + Tailwind ──► Express 5 API ──► Prisma 7 ──► PostgreSQL
        │                         │                  │        ├─ pgvector
        │                         │                  │        └─ RLS/tenant
        │                         ├─ BullMQ workers ─┤
        │                         │   outbox/DLQ     ▼
        │                         │              Redis (7-alpine)
        │                         ├─ Meilisearch / Qdrant / MinIO / LiteLLM / Ollama
        │                         └─ integrações: Stripe, Bitrix, WhatsApp Baileys,
        │                            3CX/Twilio, n8n outbound stub, Chatwoot webhook
        ▼
Telemetria: Sentry condicional + PostHog + OTel/Grafana/Loki/Tempo/Prometheus
Deploy: EC2 manual + Docker; K8s/Argo CD arquivados (ADR-011)
```

### 3.2 Arquitetura proposta (condicional — nada autorizado)

```text
┌─ Borda/edge ─────────────────────────────────────────────────────┐
│ Decisão única: Caddy (white-label/on-demand TLS + `ask` allowlist) │
│             OU Traefik (multi-serviço dinâmico)                    │
│ Depois: UM WAF/IPS — CrowdSec AppSec OU Coraza/CRS, nunca ambos   │
│ TLS: runbook Nginx/certbot atual só como baseline até POC F2      │
└───────────────────────────────────────────────────────────────────┘
        │
        ▼
App TS/ESM atual ── Prisma/RLS ── PostgreSQL canônico
   ├─ pgvector = store vetorial canônico; Qdrant apenas caso funnel existente
   ├─ Redis → Valkey (drop-in BSD-3) se POC F2 passar
   ├─ PgBouncer somente se max_connections/latência justificarem
   ├─ ElectricSQL somente se wal_level=logical for aprovado no PG prod
   └─ Meilisearch permanece busca textual/fallback
        │
        ├─ Voz: Faster-Whisper + Kokoro locais → VAD spike →
        │        LiveKit Agents OU Pipecat OU ProviderManager-TS estendido
        ├─ WhatsApp: Baileys atual; WAHA como POC alternativo;
        │        Meta Cloud API só após opt-in PEND-135
        ├─ Inbox: Chatwoot CE × inbox nativo em POC comparativa
        ├─ IA/RAG: Docling sidecar → chunks ricos; Ragas+Promptfoo para AI-005;
        │        Mem0/NeMo só condicionais
        ├─ Docs/CRM: Gotenberg para PDF real; assinatura eletrônica bloqueada
        │        por decisão jurídica/produto; Umami só em landing/
        ├─ Automação: BullMQ/outbox nativo default; Temporal×Trigger.dev×
        │        Activepieces somente após decisão de produto/orquestrador
        ├─ Webhooks saída: nativo × Svix em POC se demanda > voice-hub for real
        ├─ Billing: Stripe Billing direto baseline; OpenMeter só se metering
        │        usage-based for requisito confirmado
        └─ Qualidade: Mailpit, oasdiff, StrykerJS, Toxiproxy, Uptime Kuma,
             GlitchTip condicional, Infisical EC2, Semgrep ruleset customizado
```

### 3.3 Mapa de interoperabilidade por clusters

| Cluster | Componentes candidatos | Dependências/gates | Risco dominante |
|---|---|---|---|
| Voz/STT/TTS | 04 Faster-Whisper, 06 Kokoro, 02 WhisperX, 05 Piper, 07 Silero, 10 PyAnnote, 01 LiveKit, 03 Pipecat, 08 Jambonz, 09 Asterisk | CPU-only; sem GPU; VAD atual é energia; `ProviderManager.ts` pode ser hipótese nula; LiveKit×Pipecat = escolher UM | V-LIC Piper/GPL; licença módulos Jambonz/Asterisk; diarização HF; SIP/custo |
| WhatsApp/mensageria | 21 Evolution, 22 Chatwoot, 23 Novu, 27 WAHA, Baileys atual, Meta Cloud API | opt-out já fail-closed; **opt-in WhatsApp/PEND-135 ausente**; Cloud API é stub | risco de ban Baileys; PII em segundo sistema; licença condicional Evolution |
| E-mail/notificações | 24 Listmonk, 25 React Email, 26 Stalwart, 28 Postal, 29 Plunk, 30 Gotify, push nativo | nodemailer/SMTP atuais; Mailpit para testes; Novu exige Mongo+Redis+S3 | AGPL em Listmonk/Stalwart/Plunk; custo operacional MTA |
| IA/RAG/evals | 10–20 | LiteLLM/Ollama/Langfuse existentes; Qdrant/pgvector/Meilisearch; AI-005 indisponível | Docling advisories; Ragas dataset LGPD; vLLM sem GPU; redundância RAG |
| CRM/docs/analytics marketing | 31–40 | CRM próprio maduro; `landing/` sem analytics; PDF mockado; tracking parcial | AGPL/FSL em assinatura/forms; ownership AURORA em UI |
| Automação/webhooks/dados | 41–50 | BullMQ+outbox maduros; Temporal sem código; `@temporalio` ausente; `crawlee` dep quebrada | V-LIC n8n/Windmill/Airbyte/Convoy; segundo orquestrador; PII em CDC |
| Billing/BI | 51–60 | Stripe produto e Wallet/Plan SaaS separados; Superset provisionado sem consumo | AGPL Lago/Metabase; BI multi-tenant exige role RO/RLS; prematuridade billing |
| Segurança/LGPD/infra dados | 61–76 | RBAC/RLS/DSR/opt-out existentes; Casdoor/Infisical opt-in; Redis RSALv2/SSPL passivo | V-LIC AGPL/DSAL; K8s incompatível; wal_level/max_connections não verificados |
| Edge/SRE/realtime | 77–80, 83, 85–90 | nenhum proxy de borda documentado; OTel/Grafana completo; Kuma provisionado; Sentry DSN NV | decisão Traefik×Caddy bloqueia 68/69; K8s incompatível; monitor externo ausente |
| Qualidade/UI/evals | 91–100 | gates CI maduros; UI kit próprio; AURORA ownership; Node≥22 vs .nvmrc=20 | ownership UI; redundância Toaster/CommandPalette/VirtualTable |

### 3.4 Custos e eficiência (estimativa, não benchmark)

Modelo herdado de O01-S04: `TCO = C_infra + C_egress + C_servicos + C_operacao − C_economizado`.

| Classe de custo | IDs representativos | Leitura |
|---|---|---|
| Zero/baixo incremental | 25 React Email, 40 Umami, 66 Gitleaks, 73 pgvector, 76 Valkey, 91 Mailpit, 94 oasdiff, 95 TanStack Table, 97 Scalar | libraries, drop-in, dev/test ou consolidação do que já existe |
| Baixo-médio (container/serviço único) | 04, 06, 11, 13, 18, 30, 34, 46, 54, 61, 67, 71, 83, 85, 88, 92, 99, 100 | novos containers CPU ou gates CI; requer pin/versão e owner |
| Médio (serviço com estado ou runtime extra) | 01, 02, 03, 05, 07, 10, 12, 14, 15, 16, 17, 20, 21, 23, 27, 31, 32, 33, 36, 41, 42, 45, 49, 50, 52, 55, 57, 62, 63, 64, 68, 69, 80, 82, 86, 90, 93 | exigem compose, storage, rede interna, observabilidade e runbook |
| Alto (plataforma/stack paralela) | 08, 09, 19, 22, 24, 26, 28, 35, 37, 38, 39, 43, 44, 47, 51, 53, 56, 59, 60, 65, 70, 72, 74, 75, 79, 81, 84, 87, 89, 96 | provável passivo de BIRTH ZERO; só com requisito formal e parecer |

**Economia potencial real:** Valkey reduz passivo de licença Redis; Faster-Whisper/Kokoro reduzem custo/PII de STT/TTS; Gotenberg/React Email melhoram PDF/e-mail; Mailpit/oasdiff/StrykerJS/Toxiproxy melhoram qualidade sem serviço de produto; GlitchTip pode reduzir custo Sentry se SaaS não estiver pago. **Nenhum número de economia é benchmark** — TCO real exige POC F2 e specs da EC2.

---

## T04 — PRIORIZAÇÃO RECALIBRADA P0–P4

A prioridade original do catálogo (12 P0 / 40 P1 / 48 P2) **não foi herdada**. A recalibração usa score ponderado + classe + veto + redundância + evidência de gap real.

| Faixa | Contagem consolidada | Significado |
|---|---:|---|
| **P0** | 2 | já implementado ou adoção quase sem risco com gap real objetivo |
| **P1** | 22 | forte candidata para gate F1, sempre condicionada |
| **P2** | 36 | experimentar somente após requisito/gate específico |
| **P3** | 29 | monitorar/referência; geralmente redundante, prematuro ou dependente |
| **P4** | 11 | descartar/bloquear/incompatível/vetado |

> Contagens refletem a tabela consolidada do HTML executivo. Itens borderline permanecem PROVISÓRIOS.

### P0

| ID | Candidato | Classe | Condição |
|---:|---|---|---|
| 066 | Gitleaks | JÁ IMPLEMENTADA | manter gate; opcional pre-commit; monitorar Betterleaks |
| 091 | Mailpit | INTEGRAR | dev/test only; owner Squad 02/05; zero prod |

### P1 — pacote recomendado para decisão F1

| ID | Candidato | Classe | Condição principal |
|---:|---|---|---|
| 004 | Faster-Whisper | INTEGRAR/HOMOLOGAR | pin imagem; cliente HTTP; WER/latência pt-BR em F2 |
| 006 | Kokoro TTS | INTEGRAR/HOMOLOGAR | wrapper atualizado; SBOM deps; CPU RTF em F2 |
| 011 | Docling | HOMOLOGAR | pin ≥2.132.0; `remote_fetch` off; allowlist; sidecar CPU |
| 022 | Chatwoot | PARCIAL | POC CE×inbox nativo; mapear PII/tenancy |
| 025 | React Email | INTEGRAR | templates HTML existentes; verificar Tailwind 4 |
| 027 | WAHA | EXPERIMENTAR→HOMOLOGAR-cond | sessão sintética; SSRF; engine GOWS; não resolve Cloud API |
| 034 | Gotenberg | INTEGRAR/HOMOLOGAR | substituir PDF mock; pin; rede/allowlist; benchmark Playwright×react-pdf |
| 040 | Umami | COMPLEMENTAR | somente `landing/`/páginas públicas; não substituir PostHog |
| 061 | Infisical | INTEGRAR | corrigir runbook Render→EC2; confirmar escopo ee; opt-in |
| 067 | Semgrep | APRIMORAR | ruleset custom tenancy/PII; não relaxar gate |
| 071 | PgBouncer | EXPERIMENTAR→HOMOLOGAR | pin ≥1.26.1; medir max_connections Oracle; POC reversível |
| 073 | pgvector | JÁ IMPLEMENTADA→consolidar | verificar versão prod ≥0.8.7; decidir dedup Qdrant em F3 |
| 076 | Valkey | HOMOLOGAR | drop-in pinado; smoke BullMQ/Redis/session/rate-limit |
| 077 | Traefik | HOMOLOGAR | **somente após decisão de proxy**; testar XFF/rate-limit |
| 078 | Caddy | HOMOLOGAR | idem; on-demand TLS exige `ask` allowlist |
| 083 | Uptime Kuma | HOMOLOGAR-condicional | pin ≥2.5.13; monitor externo; status page; host separado |
| 085 | GlitchTip | INTEGRAR-condicional | confirmar Sentry SaaS ativo/pago; DSN sintético |
| 088 | Toxiproxy | EXPERIMENTAR | POC isolada injeção falha Redis/PG/LLM; não prod |
| 092 | StrykerJS | EXPERIMENTAR | escopo tenancy/RBAC/billing; mutation score informativo |
| 094 | oasdiff | HOMOLOGAR | pin ≥v1.41.0; gate report→blocking após baseline |
| 095 | TanStack Table | COMPLEMENTAR | ownership AURORA; comparativo com VirtualTable |
| 097 | Scalar | SUBSTITUIR | Node≥22; telemetria; ownership `apiDocs.ts` |

### P2 — experimentar somente com gatilho

Inclui 30 Gotify (opcional ops), 82 Flagsmith (somente se gap mobile/remote config), 80 ElectricSQL (somente se `wal_level=logical` aprovado), 63 OPA (avaliar `policies/authz.rego` órfão), 62/64 OpenFGA/Cerbos (somente se authz por objeto), 46 Svix (somente se demanda real de webhooks), 45 Trigger.dev (somente após Temporal×BullMQ), 42 Activepieces (somente se automação como feature SaaS), 49 TableFlow (somente client-side puro/base legal), 36 Typebot (somente parecer FSL+consent), 18 Ragas e 13 Promptfoo (AI-005/red-team), 16 Mem0, 10 PyAnnote, 02 WhisperX, 05 Piper, 07 Silero, 01/03 LiveKit×Pipecat, 08 Jambonz, 50 Debezium, 52 OpenMeter, 54 Superset, 55 Cube, 57 dbt, 90 Coolify monitorado, 93 Pact, 98 Tremor, 99 cmdk, 100 Sonner e demais P2 da tabela HTML.

### P3 — monitorar/referência

Referências arquiteturais e ferramentas prematuras: 09 Asterisk, 12 Presidio, 17 NeMo, 20 LlamaIndex, 21 Evolution, 23 Novu, 24 Listmonk, 26 Stalwart, 28 Postal, 31 Cal.com, 33 DocuSeal, 37 Twenty, 38 Papermark, 39 Dub.co, 47 Convoy, 48 dlt, 51 Lago, 53 Metabase, 56 Lightdash, 58 Evidence, 59 Kill Bill, 60 Hyperswitch, 65 Keycloak, 70 Fides, 75 Dragonfly, 79 Kong, 81 Unleash, 86 OpenStatus, 96 Backstage.

### P4 — descartar/bloquear/incompatível

| ID | Candidato | Motivo |
|---:|---|---|
| 014 | Crawl4AI | REDUNDANTE — Crawlee/WebScraper já escolhidos; sidecar Python+CVEs não se justificam |
| 015 | Firecrawl | V-LIC AGPL + CVE Critical no vetor de uso |
| 019 | vLLM | INCOMPATÍVEL V-TEC — sem GPU |
| 029 | Plunk | DESCARTAR — V-LIC AGPL + redundância |
| 035 | Formbricks | REFERÊNCIA/P4 — AGPL+ee; alternativa MIT própria |
| 044 | Windmill | BLOQUEADA — AGPL SaaS + redundante BullMQ/Temporal |
| 072 | CloudNativePG | INCOMPATÍVEL V-TEC — exige K8s/ADR-011 |
| 074 | ParadeDB | BLOQUEADA — AGPL + Community sem HA + redundância |
| 084 | SigNoz | REDUNDANTE — stack OTel/Grafana já cobre |
| 087 | Chaos Mesh | INCOMPATÍVEL V-TEC — K8s arquivado |
| 089 | Argo CD | INCOMPATÍVEL V-TEC — K8s arquivado |

---

## T05 — POCs F2 COM CRITÉRIOS OBJETIVOS E ROLLBACK

Nenhuma POC está autorizada. Cada item só pode executar após F1 selecionar o ID, autorizar ambiente isolado, dados sintéticos e owner/squad. Critérios abaixo são hipóteses de aceite a confirmar no gate.

| POC | Candidato(s) | Pré-condição | Aceite objetivo | Rollback |
|---|---|---|---|---|
| POC-01 | 091 Mailpit | F1 aprovar | E-mail de cadastro/reset/convite capturado em Vitest/Playwright via SMTP_*, zero envio real | remover service/vars |
| POC-02 | 076 Valkey | imagem pinada | `PING`, enqueue/dequeue BullMQ, rate-limit, replay auth Baileys e latência ≤ baseline+10% | voltar `redis:7-alpine` ou pinar `redis:7.2-alpine` |
| POC-03 | 073 pgvector + Qdrant | versão prod auditada | pgvector ≥0.8.7; recall/latency do funnelVectorStore igual ou melhor migrado para pgvector em dataset sintético | manter Qdrant opt-in |
| POC-04 | 071 PgBouncer | medir max_connections | pool estável, p95 query ≤ baseline+10%, zero `too many clients` em carga sintética | voltar `DATABASE_URL` direto |
| POC-05 | 054 Superset | role Postgres RO | dashboards internos com dados sintéticos; teste RLS/tenant; RAM dentro do limite EC2 | desabilitar serviço/compose |
| POC-06 | 083 Uptime Kuma | host externo definido | detecta indisponibilidade induzida; imagem ≥2.5.13; status page sem PII | desligar monitores/container |
| POC-07 | 085 GlitchTip | decidir Sentry | eventos sintéticos `@sentry/*` chegam; scrub PII; comparação custo/DSN | restaurar `SENTRY_DSN`/desligar |
| POC-08 | 088 Toxiproxy | ambiente teste isolado | latência/timeout/reset injetados em Redis/PG/LLM produzem falha/retry conforme contrato | remover proxy/testcontainers |
| POC-09 | 061 Infisical | runbook EC2 | rotação de segredo sem downtime; auditoria de acesso; zero segredo em logs | fallback `.env`/cofre atual |
| POC-10 | 067 Semgrep | ruleset revisado | detecta seeds de query sem tenant/PII em log; zero falso positivo em amostra baseline | desabilitar rules custom |
| POC-11 | 094 oasdiff | baseline `openapi.yaml` | detecta remoção/tipo/required breaking em spec mutada; modo report primeiro | remover step CI |
| POC-12 | 092 StrykerJS | escopo tenancy/RBAC/billing | mutation score baseline medido; runtime CI dentro do orçamento; threshold informativo | remover config/script |
| POC-13 | 004 + 006 | áudio sintético pt-BR | WER/qualidade comparável ao baseline OpenAI whisper-1/ElevenLabs; RTF CPU aceitável; zero PII externa | manter providers pagos atuais |
| POC-14 | 011 + 018 + 013 | dataset sanitizado | Docling extrai ≥90% tabelas; Ragas gera métricas reais AI-005; Promptfoo cobre asserts/red-team | desabilitar sidecar/evals |
| POC-15 | 034 + 025 | proposta/email sintético | PDF fiel e acessível; e-mail renderiza Gmail/Outlook; sem PII/segredo | voltar mock/templates atuais |
| POC-16 | 022 Chatwoot × inbox nativo | dados sintéticos | omnichannel mínimo, sync CRM sem duplicar PII, opt-out propagado, TCO menor | manter inbox atual/Chatwoot off |
| POC-17 | 027 WAHA | sessão sintética | REST send/receive estável; lock/opt-out preservados; SSRF mitigado | manter Baileys in-process |
| POC-18 | 077 × 078 | decisão proxy formal | TLS, XFF/rate-limit, headers, health, Coraza/CrowdSec hooks testados; um vencedor | voltar Nginx/manual atual |
| POC-19 | 040 Umami | somente landing | eventos cookieless; Core Web Vitals sem regressão; zero tracker na SPA | remover script/container |
| POC-20 | 095/097/099/100/98 | handoff AURORA | comparativo visual/axe; TanStack Table ≥ VirtualTable ou REDUNDANTE; Scalar Node≥22/telemetria; Sonner/cmdk/Tremor só se gap real | reverter UI para componentes atuais |
| POC-21 | 062/063/64 authz | requisito formal authz | `authz.rego` ou política equivalente passa testes positivos/negativos; RBAC/RLS intactos | manter RBAC próprio |
| POC-22 | 082 Flagsmith | gap mobile provado | remote config/flag atinge app Capacitor offline; fail-closed preservado | manter flags próprios |
| POC-23 | 080 ElectricSQL | `wal_level=logical` aprovado | Shapes tenant-safe sincronizam subset; resolução conflito offline documentada | desligar sync, manter RxDB |
| POC-24 | 046 Svix × webhook nativo | demanda real > voice-hub | entrega HMAC, retry/DLQ, debug portal ou endpoint canônico; contrato OpenAPI | manter worker atual |
| POC-25 | 042 Activepieces | decisão produto | fronteira MIT/ee mapeada; builder multi-tenant sem vazar licença | manter automations nativas |
| POC-26 | 045 Trigger.dev × Temporal × BullMQ | dor durable tasks | checkpoint/replay/observabilidade supera BullMQ em caso real; um orquestrador apenas | manter BullMQ/Temporal atual |
| POC-27 | 052 OpenMeter | requisito metering | eventos de uso batem com Ledger; enforcement fail-closed; custo aceitável | manter Wallet/Plan/Stripe |
| POC-28 | 049 TableFlow | client-side ou base legal | import CSV de planilha sintética com correção inline; zero PII para SaaS externa | usar `csv.parser.ts`/wizard nativo |
| POC-29 | 032/033 assinatura | parecer jurídico AGPL | fluxo proposta→contrato→assinatura→Deal ganho com trilha LGPD | manter gov.br stub/nativo |

---

## T06 — HTML EXECUTIVO E GATE HUMANO

Entregável: `.agents/birth-forge/birthforge-relatorio-mestre.html`.

Conteúdo obrigatório implementado:

- Tabela interativa dos **100 IDs** com ID, candidato, domínio, score, classe, prioridade P0–P4, licença, estado no repo, vetos/dependências, custo, fonte oficial e link de evidência.
- Filtros por busca, domínio, classe, prioridade, licença, veto e status.
- Seções: resumo executivo, KPIs, arquitetura atual×proposta, mapa de interoperabilidade, top candidatos, V-LIC, incompatíveis/bloqueados, POCs F2, riscos transversais, roadmap F1–F5 e handoffs por squad.
- Gráficos SVG/JS puros (sem dependência externa obrigatória): distribuição de scores, prioridade e domínio.
- Nota permanente: **PROVISÓRIO — aguarda decisão humana F1 e auditoria independente Silas; F1–F5 não autorizados**.

Gate humano de seleção a submeter:

1. Aprovar/rejeitar pacote F1 principal e condicionais.
2. Decidir licença/produto para bloco V-LIC.
3. Decidir proxy de borda Traefik×Caddy antes de CrowdSec/Coraza.
4. Autorizar verificações de infra (`wal_level`, versão pgvector prod, specs EC2, Sentry DSN, max_connections).
5. Confirmar opt-in WhatsApp/PEND-135 antes de Meta Cloud API.
6. Manter NO-GO até handoffs, ownership e auditoria.

---

## T07 — VALIDAÇÃO EM MODO LEITURA

| Verificação | Resultado |
|---|---|
| Cobertura | 100/100 IDs consolidados no HTML; ranking/licenças/vetos consolidados do S07 + sínteses de domínio |
| Baseline | SHA `4a0c45071a92fa4abe3e960ae00a64c83369c59a` re-verificado por `git rev-parse HEAD` |
| Fontes | PACK, O01, CONTROLE-100, 7 sínteses O07, catálogo fonte, protocolos, lock e relatórios de pesquisa listados |
| Casos negativos | V-LIC prevalece sobre score; incompatíveis V-TEC separados; código dormente/bugs reportados sem correção fora de escopo; nenhum benchmark inventado |
| Mutações | Nenhuma em código/Git/dependências. Escritos somente os dois artefatos documentais autorizados |
| Ferramentas | `read`, `find_file_by_name`, `grep`, `exec` somente leitura (`git rev-parse`, `git branch --show-current`) |
| Limitações | Relatórios de pesquisa parcialmente corrompidos; scores PROVISÓRIOS; specs EC2, wal_level, versão pgvector prod, Sentry DSN, custos e benchmarks NÃO VERIFICADOS; branches/worktrees equivalentes não auditadas (BIRTH ZERO) |

---

## T08 — HANDOFF

### Arquivos escritos

- `.agents/birth-forge/O07-CONSOLIDADO.md` — este consolidado.
- `.agents/birth-forge/birthforge-relatorio-mestre.html` — relatório executivo interativo standalone.

### Comandos executados

- `git rev-parse HEAD` → `4a0c45071a92fa4abe3e960ae00a64c83369c59a`
- `git branch --show-current` → `onda-037-catalogo-21-c1`
- Leitura de arquivos e listagem de artefatos; nenhum comando mutante.

### Handoffs pendentes por squad

| Squad/Agente | Pendência |
|---|---|
| 00 Astra / 09 Silas | consolidar, auditar e submeter gate F1; recuperar/registrar relatórios corrompidos se exigido |
| 90 Hélio / 93 Max / 94 Tess / 95 Íon | decisão proxy Traefik×Caddy; runbook Infisical EC2; Uptime Kuma externo; política deploy/rollback |
| 10 Mara / 11 Pietro / 13 Nilo / 16 Cora / 19 Bruno | versão pgvector prod; dedup Qdrant; wal_level/replication; PgBouncer; backup/restore |
| 20 Ciro / 21 Zara / 22 Hugo / 23 Pina / 24 Ivo / 29 Lia | oasdiff OpenAPI; webhooks Svix×nativo; Temporal×BullMQ×Trigger.dev; `@temporalio` dormente; mount `/api/developers/webhooks`; entitlements scaffold |
| 60 Aurora / 61–69 | LiveKit×Pipecat; Faster-Whisper/Kokoro; WhatsApp opt-in/Meta Cloud; WAHA; Chatwoot×inbox; push mobile; Novu/Gotify opcional |
| 70 Orion / 71–79 | Docling/Ragas/Promptfoo sidecar; Mem0/NeMo condicionais; AI-005 dataset LGPD; flags/FinOps/evals |
| 30 Violeta / 31–39 AURORA | TanStack Table, Scalar, Sonner, cmdk, Tremor, UI tokens, landing Umami, ownership formal |
| 40 Ravi / 41–49 | Gotenberg PDF; assinatura Documenso/DocuSeal após jurídico; booking/tracking nativo; surveys/forms; UTM/short links |
| 50 Atlas / 51–59 | WAHA/Meta API; React Email/Postal; TableFlow import; Airbyte/dlt escopo; webhooks entrada; Bitrix sync |
| 80 Navi / 81–89 | Flagsmith remote config; ElectricSQL wal_level; push/deep links; offline-first; mobile telemetry |
| 90/91–99 | authz OPA/OpenFGA/Cerbos somente com requisito; Keycloak/Casdoor/better-auth SSO; Semgrep ruleset; Segredos Infisical; scanners/SBOM |
| 00/02–09 QA-LGPD | Mailpit harness; DSR purge Qdrant/Meilisearch/pgvector; auditoria independente; evidências F2 |
| 05 Luma / 23 Pina | bugs `crawlee` sem dep e `@temporalio` sem dep = handoff formal, não corrigidos nesta missão |

### Bloqueios

1. F1–F5 não concedidos; NO-GO vigente.
2. Decisão Traefik×Caddy bloqueia CrowdSec/Coraza.
3. `wal_level=logical` no PG prod não verificado bloqueia ElectricSQL/Debezium/PgBouncer avaliação operacional.
4. Dedup vetorial Qdrant×pgvector pendente.
5. Decisão flags próprio×Flagsmith×Unleash pendente.
6. Arbitragem LiveKit Agents×Pipecat pendente.
7. PEND-135 opt-in WhatsApp bloqueia Cloud API.
8. `SECRETS_MANAGER_MIGRATION.md` desatualizado Render→EC2.
9. Bugs `crawlee` e `@temporalio` sem dep = código dormente/handoff squads 05/23.
10. ~10 relatórios de pesquisa em restauração; síntese depende de CONTROLE-100 + O07.
11. Specs/custo EC2, versão pgvector prod, Sentry DSN e benchmarks NÃO VERIFICADOS.

### Commits/rollback/destinação Git

- Commits propostos: **nenhum** (modo LEITURA; artefatos documentais em `.agents/birth-forge/`).
- Rollback: remoção dos dois arquivos se rejeitados; nenhuma mutação de código ocorreu.
- Destinação Git: decisão do Agente 00/Tess; submissão a Silas para auditoria independente.

**Veredito técnico (não aprovação):** o portfólio deve priorizar poucas adoções de alto valor e baixo risco (qualidade/CI, dados, docs, voz local, proxy único), evitando segundo orquestrador, segundo BI, segundo inbox, stacks AGPL/source-available e dependências GPU/K8s. Toda seleção permanece condicionada a F1 humano, POCs F2 isoladas e auditoria independente.
