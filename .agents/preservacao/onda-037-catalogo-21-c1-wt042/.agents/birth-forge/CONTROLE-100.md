# CONTROLE DE COBERTURA — 100 candidatos BIRTH FORGE

**Missão:** B360-MISSAO-BIRTH-FORGE-001 · Atualizado pelo Agente 00 · 2026-12-04
**Status:** PENDENTE → EM_PESQUISA → ENTREGUE → REVISADA (pós-síntese BF-O07) | BLOQUEADA | NV=NÃO VERIFICADA
**Legenda score:** valor = score ponderado 0–100 (PROVISÓRIO se houver critério NÃO VERIFICADO). Classe/prioridade = proposta do executor, sujeita a consolidação O07 e auditoria Silas.
**Legenda classe:** JÁ IMPLEMENTADA / PARCIALMENTE IMPLEMENTADA / INTEGRAR / HOMOLOGAR / EXPERIMENTAR / COMPLEMENTAR / REFERÊNCIA / MONITORAR / DESCARTAR / INCOMPATÍVEL / BLOQUEADA / REDUNDANTE / SUBSTITUIR / APRIMORAR.

| ID | Candidato | Categoria | P orig. | Slot | Status | Score | Classe | Prioridade recal. |
|---:|---|---|---:|---|---|---:|---|---:|
| 001 | LiveKit (+ Agents) | Voz & Telefonia | P1 | BF-O02-S01 | ENTREGUE | ~73 PROV | EXPERIMENTAR (infra stub; LiveKit Agents = arbitrar c/ Pipecat) | P2 |
| 002 | WhisperX | Voz & Telefonia | P1 | BF-O02-S01 | ENTREGUE | ~74 PROV | EXPERIMENTAR | P2 |
| 003 | Pipecat | Voz & Telefonia | P1 | BF-O02-S01 | ENTREGUE | ~66 PROV | EXPERIMENTAR (arbitrar vs LiveKit Agents) | P2 |
| 004 | Faster-Whisper | Voz & Telefonia | P1 | BF-O02-S02 | ENTREGUE | ~88 | PARCIAL → INTEGRAR/HOMOLOGAR (container órfão, falta client HTTP) | P1 |
| 005 | Piper TTS | Voz & Telefonia | P2 | BF-O02-S02 | ENTREGUE | ~72 PROV | EXPERIMENTAR (GPL-3.0 engine — V-LIC condicional) | P2 |
| 006 | Kokoro TTS | Voz & Telefonia | P2 | BF-O02-S02 | ENTREGUE | ~80 | PARCIAL → INTEGRAR/HOMOLOGAR (wrapper pin desatualizado) | P1 |
| 007 | Silero VAD | Voz & Telefonia | P1 | BF-O02-S03 | ENTREGUE | ~72 PROV | EXPERIMENTAR / P2 (VAD local/ONNX; spike antes de integrar; stack é TS) | P2 |
| 008 | Jambonz | Voz & Telefonia | P2 | BF-O02-S03 | ENTREGUE | ~65 PROV | EXPERIMENTAR condicional / P2 (melhor caminho p/ SIP real; licença comercial + infra pesada) | P2 |
| 009 | Asterisk | Voz & Telefonia | P2 | BF-O02-S03 | ENTREGUE | ~67 PROV | EXPERIMENTAR / P3 (redundante c/ Twilio+3CX; só se PBX/call-center for requisito) | P3 |
| 010 | PyAnnote Audio | Voz & Telefonia | P2 | BF-O02-S04 | ENTREGUE | ~64 | EXPERIMENTAR (diarização multi-locutor; CPU-only lento; gate HF) | P2 |
| 011 | Docling (IBM) | IA, RAG & Guardrails | P0 | BF-O02-S04 | ENTREGUE | ~76 | HOMOLOGAR recomendado / P1 (tabelas→RAG; advisories out/2026 exigem pin ≥2.132) | P1 |
| 012 | Microsoft Presidio | IA, RAG & Guardrails | P0 | BF-O02-S04 | ENTREGUE | ~65 | REFERÊNCIA / EXPERIMENTAR opcional (PII BR já coberta in-house ~80%) | P2 |
| 013 | Promptfoo | IA, RAG & Guardrails | P0 | BF-O02-S05 | ENTREGUE | ~74 PROV | EXPERIMENTAR / P2 (MIT; `eval:golden`+LLM judge já cobre núcleo; POC só p/ asserts determinísticos/red-team) | P2 |
| 014 | Crawl4AI | IA, RAG & Guardrails | P1 | BF-O02-S05 | ENTREGUE | ~52 | REDUNDANTE / P4 (Apache-2.0; repo já escolheu Crawlee+WebScraperService; Python sidecar + 12+ CVEs 2026 não se justificam) | P4 |
| 015 | Firecrawl | IA, RAG & Guardrails | P1 | BF-O02-S06 | ENTREGUE | ~56 | MONITORAR / REFERÊNCIA — **V-LIC AGPL-3.0** + CVE Critical no vetor de uso; alternativa Crawl4AI | P4 |
| 016 | Mem0 | IA, RAG & Guardrails | P1 | BF-O02-S06 | ENTREGUE | ~65 | EXPERIMENTAR / P2 (só como camada extração/recall sob governança; comparar c/ nativo) | P2 |
| 017 | NVIDIA NeMo Guardrails | IA, RAG & Guardrails | P1 | BF-O02-S07 | ENTREGUE | ~59 PROV | MONITORAR / P3 (Python sidecar; API em deprecação; reavaliar pós-Ragas) | P3 |
| 018 | Ragas | IA, RAG & Guardrails | P1 | BF-O02-S07 | ENTREGUE | ~66 | EXPERIMENTAR / P2 (destrava métricas AI-005; pin ≥0.4.4; dataset sanitizado LGPD) | P2 |
| 019 | vLLM | IA, RAG & Guardrails | P2 | BF-O02-S08 | ENTREGUE | ~46 PROV | INCOMPATÍVEL (V-TEC — sem GPU) | P4 |
| 020 | LlamaIndex | IA, RAG & Guardrails | P2 | BF-O02-S08 | ENTREGUE | ~55 PROV | EXPERIMENTAR condicional / REFERÊNCIA de design | P3 |
| 021 | Evolution API | Omnichannel & Mensageria | P0 | BF-O03-S01 | ENTREGUE | ~57 PROV | MONITORAR / P3 (Apache-2.0 c/ condições; Baileys já in-process maduro) | P3 |
| 022 | Chatwoot | Omnichannel & Mensageria | P2 | BF-O03-S01 | ENTREGUE | ~75 PROV | **PARCIALMENTE IMPLEMENTADA / P1** (container+webhook HMAC já existem; falta sync CRM e inbox) | P1 |
| 023 | Novu | Omnichannel & Mensageria | P1 | BF-O03-S01 | ENTREGUE | ~64 PROV | EXPERIMENTAR / P2 (MIT+ee; stack pesada Mongo; comparar c/ notificação nativa+push Capacitor) | P2 |
| 024 | Listmonk | Omnichannel & Mensageria | P2 | BF-O03-S02 | ENTREGUE | ~59 | MONITORAR / P3 — **AGPL-3.0** (V-LIC se multi-tenant; ok se marketing interno) | P3 |
| 025 | React Email | Omnichannel & Mensageria | P1 | BF-O03-S02 | ENTREGUE | ~79,5 | **INTEGRAR / P1** (MIT; incremental; escaping superior) | P1 |
| 026 | Stalwart Mail Server | Omnichannel & Mensageria | P2 | BF-O03-S02 | ENTREGUE | ~46 | MONITORAR / REFERÊNCIA / P3 (AGPL+EE multi-tenancy; sem consumidor JMAP hoje) | P3 |
| 027 | WAHA | Omnichannel & Mensageria | P2 | BF-O03-S03 | ENTREGUE | ~78 PROV | EXPERIMENTAR / P2 (licença real **Apache-2.0** — catálogo errou MPL-2.0) | P2 |
| 028 | Postal | Omnichannel & Mensageria | P2 | BF-O03-S03 | ENTREGUE | ~62 PROV | EXPERIMENTAR / MONITORAR / P2–P3 | P2–P3 |
| 029 | Plunk | Omnichannel & Mensageria | P2 | BF-O03-S03 | ENTREGUE | ~38 PROV | DESCARTAR / REFERÊNCIA — **V-LIC AGPL-3.0** (catálogo errou MIT) | P4 |
| 030 | Gotify | Omnichannel & Mensageria | P2 | BF-O03-S04 | ENTREGUE | ~77,5 PROV | EXPERIMENTAR / P2 (opcional) | P2 |
| 031 | Cal.com | CRM, Vendas & Fechamento | P1 | BF-O03-S04 | ENTREGUE | ~58 | REFERÊNCIA / P3 (evoluir booking nativo) | P3 |
| 032 | Documenso | CRM, Vendas & Fechamento | P1 | BF-O03-S04 | ENTREGUE | ~70 PROV | EXPERIMENTAR / P2 — **V-LIC condicional AGPL** (decisão jurídica) | P2 |
| 033 | DocuSeal | CRM, Vendas & Fechamento | P2 | BF-O03-S05 | ENTREGUE | ~55 PROV | MONITORAR / BLOQUEADA-condicional — **V-LIC AGPL** | P3 |
| 034 | Gotenberg | CRM, Vendas & Fechamento | P2 | BF-O03-S05 | ENTREGUE | ~85 | **INTEGRAR recomendado / HOMOLOGAR / P1** — lacuna real de PDF | P1 |
| 035 | Formbricks | CRM, Vendas & Fechamento | P1 | BF-O03-S06 | ENTREGUE | ~51 | REFERÊNCIA / P4 — **V-LIC AGPL + ee**; alternativa pacotes MIT | P4 |
| 036 | Typebot | CRM, Vendas & Fechamento | P1 | BF-O03-S06 | ENTREGUE | ~62 | EXPERIMENTAR / HOMOLOGAR condicional / P2 — licença real **FSL-1.1** (catálogo errou AGPL); pin ≥v3.19.1 | P2 |
| 037 | Twenty CRM | CRM, Vendas & Fechamento | P2 | BF-O03-S07 | ENTREGUE | ~62,8 PROV | REFERÊNCIA / P3 (AGPL+Enterprise; extrair padrões) | P3 |
| 038 | Papermark | CRM, Vendas & Fechamento | P1 | BF-O03-S07 | ENTREGUE | ~50 PROV | REFERÊNCIA / P3 — V-LIC provável; tracking nativo ~60% existe | P3 |
| 039 | Dub.co | CRM, Vendas & Fechamento | P2 | BF-O03-S08 | ENTREGUE | ~45 PROV | REFERÊNCIA / P3 — V-LIC provável (AGPL+ee; repo renomeado dub.link) | P3 |
| 040 | Umami | CRM, Vendas & Fechamento | P2 | BF-O03-S08 | ENTREGUE | ~76 PROV | COMPLEMENTAR / P2 (MIT verificado; só `landing/` e páginas públicas) | P2 |
| 041 | n8n | Automação & Integrações | P1 | BF-O04-S01 | ENTREGUE | ~61 PROV | PARCIAL + EXPERIMENTAR uso interno / P2 — **V-LIC SUL se SaaS embutido** | P2 |
| 042 | Activepieces | Automação & Integrações | P1 | BF-O04-S01 | ENTREGUE | ~68 PROV | EXPERIMENTAR / P2 (MIT+ee; única via licenciável p/ construtor SaaS) | P2 |
| 043 | Airbyte | Automação & Integrações | P2 | BF-O04-S01 | ENTREGUE | ~62 PROV | EXPERIMENTAR escopo-cirúrgico / P2 — **ELv2** (uso interno ok; proíbe revenda/white-label) | P2 |
| 044 | Windmill | Automação & Integrações | P2 | BF-O04-S02 | ENTREGUE | ~56 PROV | BLOQUEADA / P4 (**V-LIC forte** AGPLv3+ee p/ SaaS; redundante c/ BullMQ+Temporal) | P4 |
| 045 | Trigger.dev | Automação & Integrações | P2 | BF-O04-S02 | ENTREGUE | ~65 PROV | EXPERIMENTAR / P2 (Apache-2.0; durable tasks TS; self-host sem RBAC; redundante c/ BullMQ+Temporal) | P2 |
| 046 | Svix | Automação & Integrações | P1 | BF-O04-S02 | ENTREGUE | ~72 PROV | EXPERIMENTAR / P2 (MIT; melhor aderência à lacuna de webhooks outbound; portal self-service fora do OSS) | P2 |
| 047 | Convoy | Automação & Integrações | P1 | BF-O04-S03 | ENTREGUE | ~49 | MONITORAR / P3 — licença real **ELv2 ≠ MPL-2.0**; CVEs tenant-isolation; sobrepõe BullMQ | P3 |
| 048 | dlt | Automação & Integrações | P2 | BF-O04-S03 | ENTREGUE | ~56 | MONITORAR / P3 (Apache-2.0; Python≠TS; SSRF advisory sem patch confirmado) | P3 |
| 049 | TableFlow | Automação & Integrações | P1 | BF-O04-S03 | ENTREGUE | ~63 | EXPERIMENTAR / P2 (lacuna real import CSV; repo catálogo 404; POC exige prova client-side) | P2 |
| 050 | Debezium | Automação & Integrações | P2 | BF-O04-S04 | ENTREGUE | ~63 PROV | EXPERIMENTAR / P2 (viabilidade replication slot PG Oracle = pré-requisito) | P2 |
| 051 | Lago | Billing, BI & Analytics | P2 | BF-O04-S04 | ENTREGUE | ~50 PROV | MONITORAR / REFERÊNCIA / P3 — **V-LIC AGPL-3.0** provável; stack Rails | P3 |
| 052 | OpenMeter | Billing, BI & Analytics | P1 | BF-O04-S04 | ENTREGUE | ~64 PROV | EXPERIMENTAR / P2 (beta; Kafka novo; melhor POC do trio billing) | P2 |
| 053 | Metabase | Billing, BI & Analytics | P2 | BF-O04-S05 | ENTREGUE | ~52 | MONITORAR / REFERÊNCIA / P3 — **V-LIC AGPL** + tenants/RLS pagos | P3 |
| 054 | Apache Superset | Billing, BI & Analytics | P2 | BF-O04-S05 | ENTREGUE | ~73 | EXPERIMENTAR / P2 interno (Apache-2.0+RLS; já provisionado, zero consumo; pin `latest`) | P2 |
| 055 | Cube.dev | Billing, BI & Analytics | P2 | BF-O04-S06 | ENTREGUE | ~63 | EXPERIMENTAR / P2 (Apache-2.0/MIT; semantic layer; exige modelo novo) | P2 |
| 056 | Lightdash | Billing, BI & Analytics | P2 | BF-O04-S06 | ENTREGUE | ~52 | MONITORAR / P3 — **V-DEP dbt ausente** + ee license; redundante c/ Superset | P3 |
| 057 | dbt Core | Billing, BI & Analytics | P2 | BF-O04-S07 | ENTREGUE | ~61 PROV | EXPERIMENTAR / P2 (exige analytics store + desenho tenant; só dbt OSS; alternativa: materialized views) | P2 |
| 058 | Evidence | Billing, BI & Analytics | P2 | BF-O04-S07 | ENTREGUE | ~58 | REFERÊNCIA / P3 (**MIT confirmado**; exports PDF/CSV já cobrem ~80%) | P3 |
| 059 | Kill Bill | Billing, BI & Analytics | P2 | BF-O04-S08 | ENTREGUE | ~54 PROV | MONITORAR / REFERÊNCIA / P3 (Apache-2.0; Java/OSGi; prematuro) | P3 |
| 060 | Hyperswitch | Billing, BI & Analytics | P2 | BF-O04-S08 | ENTREGUE | ~56 PROV | MONITORAR / REFERÊNCIA / P3 (Apache-2.0 core; tiers de conectores NV; multi-PSP prematuro) | P3 |
| 061 | Infisical | Segurança & LGPD | P0 | BF-O05-S01 | ENTREGUE | ~82 PROV | **INTEGRAR recomendado / P1** (MIT+ee; container opt-in já existe; runbook decidido — corrigir doc Render→EC2) | P1 |
| 062 | OpenFGA | Segurança & LGPD | P0 | BF-O05-S01 | ENTREGUE | ~71 PROV | EXPERIMENTAR / P2 (Apache-2.0 CNCF; só se surgir requisito authz por objeto; RBAC atual cobre papel) | P2 |
| 063 | OPA | Segurança & LGPD | P1 | BF-O05-S01 | ENTREGUE | ~74 PROV | EXPERIMENTAR / P2 (Apache-2.0 CNCF Graduated; POC 1 policy piloto em CI) | P2 |
| 064 | Cerbos | Segurança & LGPD | P2 | BF-O05-S02 | ENTREGUE | ~73 PROV | EXPERIMENTAR / P2 (Apache-2.0 open-core; decisão conjunta c/ OpenFGA+OPA antes de POC) | P2 |
| 065 | Keycloak | Segurança & LGPD | P2 | BF-O05-S02 | ENTREGUE | ~55 PROV | MONITORAR / P3 (Apache-2.0; SSO/SCIM só se contrato enterprise exigir; antes: better-auth sso plugin + Casdoor já provisionado) | P3 |
| 066 | Gitleaks | Segurança & LGPD | P0 | BF-O05-S02 | ENTREGUE | ~93 | **JÁ IMPLEMENTADA / P0** (MIT; CI bloqueante ativo; opcional pre-commit hook; monitorar sucessor Betterleaks) | P0 |
| 067 | Semgrep | Segurança & LGPD | P0 | BF-O05-S03 | ENTREGUE | ~82 PROV | **JÁ IMPLEMENTADA** (CI bloqueante) → APRIMORAR com ruleset customizado / P1 | P1 |
| 068 | CrowdSec | Segurança & LGPD | P1 | BF-O05-S03 | ENTREGUE | ~73 PROV | EXPERIMENTAR / P2 — **V-DEP**: exige proxy de borda inexistente | P2 |
| 069 | Coraza WAF | Segurança & LGPD | P2 | BF-O05-S03 | ENTREGUE | ~67 PROV | EXPERIMENTAR / P2 — **V-DEP**: idem CrowdSec (alternativas na mesma decisão de proxy) | P2 |
| 070 | Ethyca Fides | Segurança & LGPD | P1 | BF-O05-S04 | ENTREGUE | ~56 | REFERÊNCIA / P3 (repo **arquivado** 2026-08; DSAR nativo já cobre Postgres) | P3 |
| 071 | PgBouncer | Banco, Cache & Infra | P0 | BF-O05-S04 | ENTREGUE | ~78 | EXPERIMENTAR / P1 (config órfã; pin ≥1.26.1 por CVEs) | P1 |
| 072 | CloudNativePG | Banco, Cache & Infra | P1 | BF-O05-S04 | ENTREGUE | ~57 | **INCOMPATÍVEL / P4 (V-TEC — exige K8s, ADR-011)** | P4 |
| 073 | pgvector | Banco, Cache & Infra | P1 | BF-O05-S05 | ENTREGUE | ~87 | **JÁ IMPLEMENTADA / P1 consolidar** (verificar versão prod ≥0.8.7 p/ CVE-2026-103484) | P1 |
| 074 | ParadeDB | Banco, Cache & Infra | P2 | BF-O05-S05 | ENTREGUE | ~50 PROV | **BLOQUEADA — V-LIC AGPL-3.0** / P4 | P4 |
| 075 | Dragonfly | Banco, Cache & Infra | P2 | BF-O05-S06 | ENTREGUE | ~51 PROV | MONITORAR / REFERÊNCIA / P3 — licença real **DSAL** (não-OSI, cap 100 vCPU) + CVEs | P3 |
| 076 | Valkey | Banco, Cache & Infra | P1 | BF-O05-S06 | ENTREGUE | ~86 | **HOMOLOGAR recomendado / P1** (BSD-3; drop-in p/ `redis:7-alpine` RSALv2/SSPL) | P1 |
| 077 | Traefik | Banco, Cache & Infra | P1 | BF-O05-S07 | ENTREGUE | ~84 PROV | HOMOLOGAR recomendado / P1 (roteamento dinâmico multi-serviço; Coraza nativo exige Hub pago) | P1 |
| 078 | Caddy | Banco, Cache & Infra | P1 | BF-O05-S07 | ENTREGUE | ~81 PROV | HOMOLOGAR recomendado / P1 (on-demand TLS p/ white-label; exige `ask` allowlist) | P1 |
| 079 | Kong Gateway | Banco, Cache & Infra | P2 | BF-O05-S08 | ENTREGUE | ~58 PROV | MONITORAR / REFERÊNCIA / P3 (prematuro; OSS congelado em 3.9.x) | P3 |
| 080 | ElectricSQL | Banco, Cache & Infra | P2 | BF-O05-S08 | ENTREGUE | ~72 PROV | EXPERIMENTAR / P2 (read-path realtime mobile; exige `wal_level=logical` no PG prod) | P2 |
| 081 | Unleash | Flags, Observabilidade & SRE | P1 | BF-O06-S01 | ENTREGUE | ~62 PROV | MONITORAR/REFERÊNCIA / P3 (V-LIC: AGPLv3 desde v8.0.0; Edge OSS EOL 2026-12-31) | P3 |
| 082 | Flagsmith | Flags, Observabilidade & SRE | P2 | BF-O06-S01 | ENTREGUE | ~69 PROV | EXPERIMENTAR / P2 (BSD-3; remote config core = caso mobile; CVEs condicionais) | P2 |
| 083 | Uptime Kuma | Flags, Observabilidade & SRE | P1 | BF-O06-S01 | ENTREGUE | ~79 PROV | **PARCIALMENTE IMPLEMENTADA → HOMOLOGAR-condicional / P1** (MIT; container opt-in existe; lacuna real monitor externo; pinar ≥2.5.13) | P1 |
| 084 | SigNoz | Flags, Observabilidade & SRE | P2 | BF-O06-S02 | ENTREGUE | ~61 PROV | REDUNDANTE / P3 (licença real **MIT+ee**, não Apache-2.0; stack Grafana já cobre) | P3 |
| 085 | GlitchTip | Flags, Observabilidade & SRE | P2 | BF-O06-S02 | ENTREGUE | ~78 PROV | **INTEGRAR recomendado / P1 condicional** (MIT; drop-in DSN; depende de Sentry SaaS ativo/pago) | P1 |
| 086 | OpenStatus | Flags, Observabilidade & SRE | P2 | BF-O06-S02 | ENTREGUE | ~60 PROV | EXPERIMENTAR / P3 (**AGPL-3.0**; comparar Uptime Kuma/OpenStatus Cloud) | P3 |
| 087 | Chaos Mesh | Flags, Observabilidade & SRE | P2 | BF-O06-S03 | ENTREGUE | ~43 | **INCOMPATÍVEL / P4 (V-TEC — exige K8s, ADR-011)** | P4 |
| 088 | Toxiproxy | Flags, Observabilidade & SRE | P1 | BF-O06-S03 | ENTREGUE | ~86 | EXPERIMENTAR recomendado / P1 (MIT; injeção de falha em testes — lacuna real) | P1 |
| 089 | Argo CD | Flags, Observabilidade & SRE | P2 | BF-O06-S03 | ENTREGUE | ~40 | **INCOMPATÍVEL / P4 (V-TEC — K8s arquivado, ADR-011)** | P4 |
| 090 | Coolify | Flags, Observabilidade & SRE | P1 | BF-O06-S04 | ENTREGUE | ~62 PROV | MONITORAR / P2 (Apache-2.0; decisão de plataforma conflita c/ LOCAL-FIRST; CVEs severos históricos) | P2 |
| 091 | Mailpit | Qualidade, DevEx & UI | P0 | BF-O06-S04 | ENTREGUE | ~91 | **INTEGRAR recomendado / P0** (MIT; gap real: zero teste E2E de e-mail; drop-in em SMTP_*) | P0 |
| 092 | StrykerJS | Qualidade, DevEx & UI | P1 | BF-O06-S04 | ENTREGUE | ~80 | EXPERIMENTAR / P1 (Apache-2.0; mutation testing ausente; POC escopo tenancy/RBAC/billing) | P1 |
| 093 | Pact JS | Qualidade, DevEx & UI | P2 | BF-O06-S05 | ENTREGUE | ~61 PROV | EXPERIMENTAR / P2 (MIT; contratos TS+Schemathesis cobrem ~80%; só se surgir consumidor versionado externo) | P2 |
| 094 | oasdiff | Qualidade, DevEx & UI | P0 | BF-O06-S05 | ENTREGUE | ~84 | **HOMOLOGAR recomendado / P1** (Apache-2.0; gap real: breaking changes de spec não detectados; pinar ≥v1.41.0) | P1 |
| 095 | TanStack Table | Qualidade, DevEx & UI | P0 | BF-O06-S06 | ENTREGUE | ~85 PROV | COMPLEMENTAR / P1 (MIT; headless sort/filter p/ VirtualTable próprio; ownership AURORA) | P1 |
| 096 | Backstage | Qualidade, DevEx & UI | P2 | BF-O06-S06 | ENTREGUE | ~57 PROV | REFERÊNCIA / P3 (Apache-2.0; app separada pesada; valor equivalente via `/api/agents` in-app) | P3 |
| 097 | Scalar | Qualidade, DevEx & UI | P1 | BF-O06-S07 | ENTREGUE | ~81,5 PROV | **SUBSTITUIR recomendado / P1** (MIT; troca swagger-ui; checar telemetria + Node≥22) | P1 |
| 098 | Tremor | Qualidade, DevEx & UI | P1 | BF-O06-S07 | ENTREGUE | ~67,8 PROV | EXPERIMENTAR / P2 com viés REFERÊNCIA (Apache-2.0; upstream inativo; redundante c/ UI kit) | P2 |
| 099 | cmdk | Qualidade, DevEx & UI | P1 | BF-O06-S08 | ENTREGUE | ~70 PROV | EXPERIMENTAR / P2 (MIT; CommandPalette próprio já completo — recomendação: REUTILIZAR atual) | P2 |
| 100 | Sonner | Qualidade, DevEx & UI | P1 | BF-O06-S08 | ENTREGUE | ~76 PROV | EXPERIMENTAR / P1-condicional→P2 até POC F2 (MIT; Toaster próprio existe c/ 361 call sites; ganho real = undo/actions; shim possível) | P2 |

## Resumo (2026-12-04 — 40/40 slots ENTREGUE · COBERTURA COMPLETA)

- **100 IDs · 40 slots ENTREGUE · 0 pendentes** — IDs 01–100 todos pesquisados com ficha 20 perguntas + score ponderado + classificação + prioridade recalibrada. Relatórios entregues em texto de notificação; consolidação persistente em andamento (artefatos `.agents/birth-forge/`).
- **Fortes candidatas P1 (recomendação de seleção F1, sujeito a governança):** Mailpit (91, INTEGRAR/P0), pgvector-consolidar (73, JÁ IMPLEMENTADA/P1), Valkey (76, HOMOLOGAR/P1), Gotenberg (34, INTEGRAR/P1), oasdiff (94, HOMOLOGAR/P1), TanStack Table (95, COMPLEMENTAR/P1), Uptime Kuma (83, HOMOLOGAR-cond/P1), Infisical (61, INTEGRAR/P1), Scalar (97, SUBSTITUIR/P1), GlitchTip (85, INTEGRAR-cond/P1), Toxiproxy (88, EXPERIMENTAR/P1), PgBouncer (71, EXPERIMENTAR/P1), Faster-Whisper (4, ~88), Kokoro (6, ~80), React Email (25, ~79,5), Docling (11, ~76 HOMOLOGAR/P1), Chatwoot (22, PARCIAL/P1), Semgrep-aprimorar (67, APRIMORAR/P1), StrykerJS (92, EXPERIMENTAR/P1), Traefik (77, HOMOLOGAR/P1), Caddy (78, HOMOLOGAR/P1), Umami (40, COMPLEMENTAR/P2 forte).
- **INCOMPATÍVEIS confirmados:** vLLM (19), CloudNativePG (72), Chaos Mesh (87), Argo CD (89) — todos V-TEC (sem GPU ou sem K8s, ADR-011).
- **V-LIC (AGPL/SSPL/FSL/ELv2/DSAL) acumulados — decisão jurídica necessária na síntese:** Firecrawl(15), Plunk(29), Documenso(32), DocuSeal(33), Formbricks(35), Typebot(36-FSL), Listmonk(24), Stalwart(26), Twenty(37), Papermark(38), Dub(39), Lago(51), Metabase(53), ParadeDB(74), Dragonfly(75-DSAL), OpenStatus(86), n8n-SaaS(41), Airbyte-white-label(43), Convoy(47-ELv2), WAHA(27-apos corrigido Apache-2.0), Cal.com(31-MIT fork).
- **Divergências de licença do catálogo detectadas:** ID 02 WhisperX (BSD-4→BSD-2), ID 05 Piper (MIT→GPL-3.0), ID 27 WAHA (MPL-2.0→**Apache-2.0**), ID 29 Plunk (MIT→**AGPL-3.0**), ID 31 Cal.com (AGPL→cal.diy **MIT**), ID 36 Typebot (AGPL→**FSL-1.1**), ID 47 Convoy (MPL-2.0→**ELv2**), ID 75 Dragonfly (BSL→**DSAL**), ID 84 SigNoz (Apache-2.0→**MIT+ee**), ID 49 TableFlow (repo 404; artefato real csv-import MIT).
- **Achados de repo novos (corrigem/complementam O01):** `crawlee` importado sem declaração em package.json (dep quebrada — handoff Squad 05); pipeline Whisper/STT já existe (`whisper.worker.ts`, `whisperTranscription.service.ts`, `transcribeConversation.worker.ts`); canal público DSR LGPD JÁ implementado (`dsrRequest.*`); `temporal-workers/` tem código que importa `@temporalio/*` ausente do package.json (dormente); `entitlements/checker.ts` sem consumidor encontrado; `csv.parser.ts` órfão; Superset provisionado mas não consumido; ClickHouse só em overlay Langfuse (alegação do catálogo "ClickHouse na stack" = falsa).
- **Gaps LGPD reais identificados:** expurgo DSR não cobre Qdrant/Meilisearch/pgvector (só Redis+MinIO) — handoff Squad 07/08; pgvector versão em produção não verificada (CVE-2026-103484).
