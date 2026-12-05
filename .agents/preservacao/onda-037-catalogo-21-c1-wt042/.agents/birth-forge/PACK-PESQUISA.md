# PACK DE CONTEXTO — Pesquisa individual BF-O02–BF-O06

**Missão:** B360-MISSAO-BIRTH-FORGE-001 · **Uso:** leitura obrigatória de todo executor de pesquisa (slots S01–S08 das ondas BF-O02 a BF-O06).
**Modo:** LEITURA + pesquisa web. Proibido: instalar, clonar repos para o projeto, alterar código/lockfiles, executar git mutante, POCs, tráfego real. Relatório retorna ao Agente 00 — não é aprovação.

## 1. Fontes canônicas (ler antes de pesquisar)

| Arquivo | Conteúdo |
|---|---|
| `…\BIRTHUB360_BIRTH_FORGE_PROMPTS\ONDAS\BF-OXX_*\SYY_*.txt` | **SEU PROMPT DE SLOT** — escopo, IDs, tarefas T01–T08, detalhes dos candidatos. Executar integralmente. |
| `…\BIRTHUB360_BIRTH_FORGE_PROMPTS\06_CATALOGO_100_FONTE.txt` | Transcrição dos 100 candidatos (metadados fiéis ao HTML). |
| `…\BIRTHUB360_BIRTH_FORGE_PROMPTS\07_FICHA_INDIVIDUAL_E_SCORE.txt` | Ficha de 20 perguntas + rubrica. |
| `D:\Github\Birthub-360\.agents\birth-forge\O01-CONSOLIDADO.md` | **Contexto interno consolidado** — leia as seções 3–6 antes de fichar. |
| `D:\Github\Birthub-360\.agents\birth-forge\CONTROLE-100.md` | Tracker de cobertura (não editar). |
| HTML fonte: `C:\Users\Marcelo\Desktop\birthhub360-top100-opensource.html` | SHA-256 `ed17727a…e3738` verificado; demos/métricas = ilustrativas, NUNCA benchmark. |

## 2. Estado real do repo (resumo BF-O01-S02 — evidência completa no consolidado)

Monolito TS/ESM: Express 5 + BullMQ + Prisma 7 + Postgres (Oracle remoto; pgvector local :5434 opt-in) + Redis + Meilisearch + MinIO + LiteLLM + Ollama + Qdrant + Langfuse + OTel/Grafana. React 19 + Vite + Tailwind 4 + Capacitor. ~100+ modelos Prisma. >100 skills em `.agents/skills/`. **Sem MCPs.**

Lacunas reais confirmadas: pipeline STT/TTS neural (só Twilio TwiML; whisper/kokoro só em compose sem cliente; ElevenLabs sem `<Play>`); Temporal provisionado sem código; WhatsApp só Baileys (sem Meta Cloud API — NÃO VERIFICADO exaustivamente); feature flags próprios (não OpenFeature); promptfoo config sem binário; socket.io provavelmente morto; sem gate de licença no CI.

Redundâncias a avaliar: pgvector×Qdrant×Meilisearch; Sentry×(GlitchTip/SigNoz candidatos); Grafana stack×SigNoz; n8n container×(Activepieces/Windmill/Trigger.dev); flags próprios×Unleash/Flagsmith; Temporal×BullMQ×n8n.

CI: 28 workflows, ubuntu-latest (+macos p/ iOS). Gates: gitleaks, trivy, semgrep, codeql, sonarqube, sbom, schemathesis, playwright, k6, vitest, build.

## 3. Rubrica e ficha (obrigatório por candidato)

**20 perguntas:** 1 problema real; 2 já resolvido?; 3 branch/worktree com equivalente?; 4 alternativa sem dependência; 5 vantagem mensurável; 6 complementa/substitui; 7 componentes afetados; 8 agentes/squads; 9 módulos; 10 alterações arquiteturais; 11 serviços adicionais; 12 riscos; 13 TCO; 14 infra; 15 segurança/LGPD; 16 UX; 17 manutenção; 18 escala; 19 integração; 20 rollback.

**Score ponderado (pesos fixos):** benefício 20 · compatibilidade 15 · segurança/LGPD 15 · custo 10 · licença/comercial 10 · maturidade 10 · integração 10 · desempenho 5 · não-redundância 5.

**Faixas:** ≥90 prioridade máxima · 75–89 forte · 60–74 experimentar · 40–59 monitorar/referência · <40 não recomendar. **Recalibrar P0–P4** (P0=≥90 sem veto; P1=75–89; P2=60–74; P3=40–59; P4=<40/veto/redundante).

**17 classificações:** JÁ IMPLEMENTADA · PARCIALMENTE IMPLEMENTADA · REUTILIZAR · APRIMORAR · COMPLEMENTAR · INTEGRAR · SUBSTITUIR · EXTRAIR · REFERÊNCIA · EXPERIMENTAR · HOMOLOGAR (recomendação) · MONITORAR · REDUNDANTE · INCOMPATÍVEL · DESCARTAR · BLOQUEADA · NÃO VERIFICADA.

**Regras de evidência:** declarações do catálogo são hipóteses; licença/versão/URL/desempenho exigem fonte oficial datada; `NÃO VERIFICADO` não é zero nem aprovação (score fica PROVISÓRIO); evidência ausente → declarar lacuna; métricas do HTML nunca são benchmark.

## 4. Vetos (prevalecem sobre score)

| ID | Gatilho |
|---|---|
| V-SEC | CVE crítico/alto não corrigido explorável no contexto; falha isolamento tenant; vazamento PII; segredo exposto; ausência base legal; incompatível c/ LGPD no escopo |
| V-LIC | Licença incompatível c/ uso pretendido (SaaS multi-tenant/embarcado); SPDX declarada ≠ verificada no tag; termos de modelo/dataset/enterprise não verificados p/ o uso |
| V-CMP | Viola consentimento/opt-out/retenção/auditoria/B-01–B-14/políticas vigentes |
| V-TEC | Runtime/SO não suportado; dependência impossível no ambiente; conflito arquitetural irreversível |
| V-DEP | Depende de candidato vetado/indisponível/não autorizado |
| V-GOV | Exigiria alterar arquivos de outro agente/contornar AURORA-NEXUS-BIRTH ZERO/Tess/lock |
| V-OPS | Exigiria mensagens/chamadas/cobrança/deploy/tráfego real/rotação credenciais/produção |

**Presunções fortes (confirmar com fonte oficial):** AGPL-3.0 servido como rede multi-tenant → V-LIC provável; n8n "Sustainable Use" proíbe oferecer automação como serviço a terceiros → V-LIC provável; SSPL/RSALv2 → V-LIC; BSL/ELv2 → verificar Use Grant/escopo.

## 5. Pesquisa externa — exigências

Para cada candidato registrar (template REG-FONTE do O01-S03): repo oficial URL, última release/tag + data, commit SHA quando relevante, **LICENSE verificada** (SPDX real no tag/release — não badge), componentes enterprise (`ee/`, dirs pagos), licença de modelos/datasets/pesos embarcados, termos de uso como serviço, CVEs recentes (fonte + data), CPU/RAM/GPU/storage estimados, Windows/Linux, self-host vs SaaS, pricing se aplicável, telemetria/phone-home, manutenção (commits/releases recentes, bus factor), integrações (APIs, webhooks, SDKs Node/Python).

Se webfetch/web_search falhar ou fonte indisponível → marcar `NÃO VERIFICADO` e seguir; não inventar.

## 6. Confronto com o repo — exigências

Localizar solução atual equivalente com **evidência arquivo:linha** (ou declarar LACUNA). Verificar branches/worktrees não integradas apenas por evidência documental (`.agents/ESTADO_ATUAL.md`, locks) — não auditar Git (domínio BIRTH ZERO). Identificar: overlap/redundância, gap real, alternativa nativa existente, componentes/squads afetados (usar roster AGENTS.md: squads 00–100), serviços adicionais necessários, riscos tenant/LGPD, UX impacto, plano de integração/POC mensurável/rollback.

Cuidado com ownership: UI/tokens → AURORA (S30+); estabilidade/backend → NEXUS; Git → BIRTH ZERO/Tess; esta missão só propõe.

## 7. Formato de entrega (por slot)

1. **Preflight** (ID real do slot = seu agent_id; gate LEITURA; base SHA).
2. **Por candidato (ID):** ficha completa com as 20 perguntas respondidas, tabela de scores por critério (nota + status VERIFICADO/PARCIAL/NÃO VERIFICADO + fonte), score final ou PROVISÓRIO, classificação + justificativa, prioridade recalibrada P0–P4, vetos aplicáveis, dependências (IDs), comparação com alternativas do catálogo, REG-FONTE resumido.
3. **Handoff** T01–T08 resumido: status por tarefa, evidências, bloqueios, veredito técnico (não aprovação).
4. Separar explicitamente: **FATOS** (com fonte) / **HIPÓTESES** / **NÃO VERIFICADO**.
