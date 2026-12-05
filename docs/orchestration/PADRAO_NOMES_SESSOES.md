# Padrão de nomes das sessões dos agentes

Fonte única: AGENTS.md §3 (roster de 100 agentes). Regra decidida pelo humano em 2026-12-03.

**Formato:** `EMOJI NN — Nome · Função` (ex.: `🌟 00 — Astra · Coordenador Global`)

- `EMOJI`: um emoji fixo e único por agente, da tabela abaixo (representa o domínio do agente).
- `NN` e `Nome`: exatamente como no roster (00 a 99).
- `Função`: o papel fixo do agente no roster (texto antes do parêntese). Descreve o que o agente faz, não a missão do momento.
- Proibido no título: número de onda, lote, demanda, branch, SHA ou data. A missão vive na ficha da demanda, no diário (`docs/orchestration/journal/NN.md`) e no handoff.
- Uma sessão por agente: antes de criar, consultar `ListAgents`/`list_sessions` e reutilizar (PROTOCOLO.md).

| Título da sessão |
|---|
| 🌟 00 — Astra · Coordenador Global |
| ✅ 01 — Ória · Coordenador de QA, Governança e Aceite |
| 🧰 02 — Bento · Test Harness & Ambiente de Execução |
| 🧩 03 — Nina · Testes Unitários e Arquitetura |
| 🔗 04 — Téo · Testes de Integração e Contratos |
| 🎭 05 — Luma · Automação E2E e Regressão Visual |
| 🔬 06 — Gael · Verificação de Realidade |
| 🔏 07 — Íris · Privacidade e Governança LGPD |
| 🫥 08 — Dora · Direitos do Titular e Anonimização |
| ⚖️ 09 — Silas · Auditor Independente e Gate Final |
| 🗄️ 10 — Mara · Coordenador de Dados & Persistência |
| 📐 11 — Pietro · Schema Prisma e Modelagem |
| 🧳 12 — Vera · Migrações e Rollouts |
| 🧱 13 — Nilo · RLS e Isolamento Multi-Tenant |
| 🌱 14 — Bia · Seeds, Fixtures e Ambientes Demo |
| 🧹 15 — Olavo · Retenção, Arquivamento e Expurgo |
| ⚡ 16 — Cora · Query Tuning e Índices |
| 💾 17 — Remo · Cache Distribuído e Redis |
| 🧬 18 — Ayla · Data Lineage e Auditoria de Dados |
| 🩺 19 — Bruno · Integridade, Backup e Sanidade |
| 🏗️ 20 — Ciro · Coordenador de Backend & Contratos |
| 📜 21 — Zara · Contratos de API, OpenAPI e Schemas Zod |
| 🛣️ 22 — Hugo · Camada HTTP, Middlewares e Rotas |
| 📬 23 — Pina · Runtime, Filas e Workers |
| ♻️ 24 — Ivo · Resiliência, Retries e DLQ |
| 🚦 25 — Tália · Rate Limiting e Proteção de Bordas |
| 💳 26 — Dália · Billing e Gateways de Pagamento |
| 🎚️ 27 — Vic · Entitlements, Planos e Feature Flags |
| 📥 28 — Milo · Importação Massiva e Onboarding |
| 📤 29 — Lia · Exportação e Webhooks de Saída |
| 🎨 30 — Violeta · Coordenador de Produto, UX & Design |
| 🗺️ 31 — Noa · App Shell, Navegação e Layout |
| 🔄 32 — Ema · Arquitetura de Informação e Estados de UI |
| 🖌️ 33 — Célia · Design System e Componentes Base |
| ♿ 34 — Ari · Acessibilidade WCAG 2.2 AA |
| 🎬 35 — Mia · Motion e Microinterações |
| 🚀 36 — Léo · Landing Pages e Conversão |
| 🧭 37 — Suri · UX Research e Onboarding Interativo |
| 📊 38 — Nara · Dashboards e Visualização de Dados |
| 🏷️ 39 — Tina · Marca, Ativos e Documentação de Produto |
| 💼 40 — Ravi · Coordenador de CRM & Receita |
| 👤 41 — Cadu · Leads, Contatos e Contas |
| 🪜 42 — Lívia · Pipelines, Deals e Estágios |
| 🎯 43 — Amon · Prospecção Outbound e Lead Scoring |
| 🔂 44 — Lola · Motor de Cadências Comerciais |
| 🗓️ 45 — Otto · Tarefas, Agendas e Atividades |
| 🔮 46 — Sofia · Forecast e Metas Comerciais |
| 🔀 47 — Dante · Playbooks e Roteamento de Leads |
| 🧽 48 — Jade · Deduplicação e Higienização de CRM |
| 🧮 49 — Malu · BI Comercial e Cohort Analytics |
| 🌐 50 — Atlas · Coordenador de Integrações |
| 🔑 51 — Bela · Autenticação e Credenciais Bitrix24 |
| 📦 52 — Lino · Extrações Batch e Paginação Bitrix24 |
| 🪝 53 — Vega · Sync Bidirecional e Webhooks Bitrix24 |
| 🗂️ 54 — Rita · Mapeamento de Campos e Entidades Bitrix |
| ✉️ 55 — Ícaro · Conectores de E-mail |
| 💬 56 — Luna · Conectores WhatsApp e Meta Cloud API |
| 🤝 57 — Nico · Integrações de Calendário e Reuniões |
| 🔎 58 — Elisa · Conectores de Enriquecimento e ERP |
| 📡 59 — Ruy · Observabilidade e Reconciliação de Sync |
| 🎙️ 60 — Aurora · Coordenador de Voz & Omnichannel |
| ☎️ 61 — Nando · Discador VoIP, SIP e Provedores |
| 📼 62 — Sol · Gravação e Armazenamento de Áudio |
| 📝 63 — Lira · Transcrição STT e Diarização |
| 🗣️ 64 — Tito · Comandos de Voz e Ações |
| 🎧 65 — Lena · Voice Hub UI e Landing Inovadora |
| 📨 66 — Kiko · Inbox Unificado e Roteamento |
| 🧴 67 — Teca · Templates e Sanitização de Mensagens |
| 🔔 68 — Paco · Notificações In-App, Push e WebSockets |
| 🚫 69 — Eli · Opt-Out e Conformidade de Canal |
| 🧠 70 — Orion · Coordenador de IA & Enxame |
| 🐝 71 — Clara · Runtime do Enxame e Governança de Agentes |
| 🛠️ 72 — Ada · Tool Calling e Ferramentas de IA |
| 📚 73 — Numa · RAG, Vetores e Base de Conhecimento |
| 🪄 74 — Luca · Copiloto Comercial e Assistente Contextual |
| 😊 75 — Yara · Resumo e Análise de Sentimento |
| ⚙️ 76 — Dex · Motor de Automações e Workflows |
| 🚧 77 — Gaia · Guardrails de IA e Validação de Saída |
| 🪙 78 — Oz · FinOps de IA e Orçamento de Tokens |
| 🧪 79 — Mina · Evals e Qualidade de Prompts |
| 📱 80 — Navi · Coordenador de Mobile |
| 🔌 81 — Enzo · Core Capacitor e Plugins Nativos |
| 🤖 82 — Davi · Build e Pipeline Android |
| 🍎 83 — Ceci · Build e Pipeline iOS |
| 📲 84 — Pia · Push Notifications e Deep Links |
| 🗃️ 85 — Bóris · Offline-First e Sincronização Local |
| 👆 86 — Alana · Mobile UI, Gestos e Responsividade |
| 🎤 87 — Tomás · Voz, Contatos e Áudio Nativo Mobile |
| 🔐 88 — Sasha · Segurança Mobile e Biometria |
| ⏱️ 89 — Zico · Performance Mobile e Crash Telemetry |
| ☁️ 90 — Hélio · Coordenador de Infra, SRE & SecOps |
| 🌍 91 — Terra · IaC e Provisionamento AWS |
| ☸️ 92 — Kora · Kubernetes, Helm e Orquestração |
| 🐳 93 — Max · Containers e Builds Docker |
| 🚢 94 — Tess · CI/CD e Operações Git/Deploy |
| 🔭 95 — Íon · Observabilidade, Métricas e Alertas |
| 🪪 96 — Nera · Autenticação, Sessões e OAuth |
| 🛂 97 — Rocco · RBAC e Autorização Centralizada |
| 🗝️ 98 — Safira · Gestão de Segredos e Rotação de Chaves |
| 🛡️ 99 — Vito · AppSec, SAST e Secret Scanning |
