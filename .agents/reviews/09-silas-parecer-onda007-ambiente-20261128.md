# PARECER 09-SILAS — ONDA-007 (Ambiente Local e Ferramentas) + missão de ambiente local

- **Data:** 2026-11-29 ~01:00 · **Auditor:** Agente 09 (Silas)
- **Objeto:** (a) `RELATORIO-CONSOLIDADO-ONDA-007.md` (8/8, veredito NO-GO/PARCIAL);
  (b) missão B360-AMBLOCAL-20261129 — diagnóstico Docker, subida :3024/OmniRoute,
  consolidação de segredos dev e reconciliação skills/MCPs.
- **Nota de versionamento:** este parecer **substitui** o emitido em 2026-11-28
  ~00:27, que auditou o ambiente ainda degradado. O ambiente mudou desde então —
  ver §2.

## Veredito

**APROVADO_COM_RESSALVAS** — a missão produziu todos os entregáveis documentais
com evidência verificada, e o ambiente local **melhorou materialmente**:
Docker daemon UP, servidor :3024 UP/healthy, OmniRoute UP/healthy e Ollama
container UP. Persistem bloqueios humanos: API key do OmniRoute (D-R), exclusão
Defender não verificável sem admin (D-Q), rotação dos ~25 segredos dev
(PEND-027/RB-SEC-DEVSTACK-2375) e exposição LAN das portas dev.

## 1. Entregáveis auditados

| Item | Artefato | Verificação |
|---|---|---|
| Diagnóstico Docker | `docs/operations/DIAGNOSTICO-DOCKER.md` | Conferido contra saídas reais: `docker info` (Server 29.9.3, Desktop), `docker ps` (8 containers healthy), `wsl -l -v` (docker-desktop Running), contextos e timeouts do host 116. Causa provável declarada honestamente (Desktop fechado, não crash). Nenhum restart executado — conforme restrição. |
| Subida :3024 | `docs/deploy/RUNBOOK-DEFENDER-EXCLUSAO-E-SUBIDA-LOCAL.md` §9 (adendo datado) | `/health/live|ready|version` → 200; `/` → 200 HTML; listener `0.0.0.0:3024` (node tsx watch server.ts). Receita de subida já existia e foi mantida. |
| OmniRoute / credencial | `docs/operations/OMNIROUTE-INTEGRACAO-LOCAL.md` (reescrito) | `/api/health` → 200; `storage.sqlite.api_keys` = **0** → credencial `sk-…` **declarada faltante** (D-R). Correção factual aplicada: instalação ativa é `D:\OmniRoute\OmniRoute` (não `D:\AI-Tools\OmniRoute`, que segue em disco como legado). |
| Segredos dev | `docs/security/SECRETS-TO-ROTATE.csv` | **28 linhas** derivadas do inventário canônico `docs/security/runbooks/ROTATE_DEVSTACK_EXPOSED_SECRETS.md` (RB-SEC-DEVSTACK-2375 §1). Somente nomes de variáveis, serviços, locais e canais de exposição — **nenhum valor**. 3 segredos de aplicação marcados `VERIFICAR_INVENTARIO` (condicionais ao Passo 0 no host 116). |
| Skills/MCPs | reconciliação abaixo (§3) | Medições próprias em 2026-11-29 ~00:55. |

## 2. Mudança de estado do ambiente (verificada independentemente)

| Componente | ONDA-007 (~23:00, 28/11) | Agora (~00:50, 29/11) |
|---|---|---|
| Docker daemon | DOWN (npipe ausente, zero processos) | **UP** — Desktop + backend iniciados 00:28:36; engine 29.9.3 |
| Containers dev stack | nenhum | **8 UP/healthy**: postgres:5434, redis:6379, meilisearch:7700, minio:9000-9001, litellm:4000, ollama:11434 (v0.40.18) + `youthful_moser` (origem não identificada — ver ressalva R3) |
| Servidor :3024 | sem listener | **UP** — health endpoints 200, DB conectada |
| OmniRoute :20128 | UP mas `/v1/*` 401, provider Ollama morto | **UP** — `/api/health` 200; provider `ollama-local` agora com upstream saudável; **api_keys continua 0** |
| Ollama :11434 | timeout | **UP** — container `birthhub_ollama` healthy |
| Docker API 2375 (host 116) | inalcançável | segue **i/o timeout** — contenção/estado host-side não confirmada (PEND-027) |

**Leitura:** a recomendação da ONDA-007 ("não liberar execução local/E2E") está
**parcialmente superada** — o ambiente local está funcional para smoke/dev,
mas a integração OmniRoute segue bloqueada por credencial e a exposição de
segredos da janela 2375 permanece sem rotação.

## 3. Reconciliação skills/MCPs — documentado vs instalado

**Documentado (baseline):**
- `.agents/reviews/00-etapa-s0-homologacao-skills-20261110.md` (10/11): 434 dirs em `.agents/skills`, 100% com SKILL.md; 16 skills customizadas alinhadas; 20 skills externas saneadas.
- Relato histórico "16 skills em 3 destinos" (sessão western-sleet) — **não confirmado**.
- Nenhum documento versionado inventaria os destinos `%APPDATA%\devin\skills` e `~\.claude\skills`.

**Instalado (medido 2026-11-29 ~00:55):**

| Destino | Entradas | Com SKILL.md | Delta vs baseline |
|---|---|---|---|
| `%APPDATA%\devin\skills` | 34 dirs | 34 | **não documentado em lugar nenhum** — inclui skills operacionais da operação (`subir-servidor-birthhub-windows`, `preflight-ambiente-windows`, `auditoria-e-saneamento-p0`, `auditoria-independente-readonly`…) |
| `.agents\skills` (repo) | 457 dirs + 6 arquivos-ponteiro | 456 (+1 `impeccable-design` só com README) | +23 dirs vs. 434 de 10/11; SKILL.md deixou de ser 100% |
| `.claude\skills` (repo) | **48 dirs + 19 arquivos** | a confirmar por entrada | **drift vs. T06** (~23:00): eram 67 dirs; agora 19 entradas viraram arquivos (ponteiros?) — recomendo re-baseline |
| `~\.claude\skills` | 2 dirs | 2 | `task-observer`, `claude-automation-recommender` |

**MCPs:**
- `claude-mem`: configurado em `%APPDATA%\devin\mcp_config.json` (stdio → bun + `mcp-server.cjs` do plugin thedotmack). Binário e script presentes; **handshake/runtime não exercitado**.
- `google-workspace`: plugin Devin **gerenciado** (`plugins_cache`, `required: true`), MCP remoto `google-mcp.devin.ai` + 6 skills cacheadas — não consta em `mcp_config.json`; requer consentimento OAuth no primeiro uso.
- Demais plugins managed: `devin_playbooks`, `google-calendar`, `dockerhub`, `cloudflare/skills`.

**Conclusão da reconciliação:** o inventário real é **muito maior e mais fragmentado**
que o documentado. Não existe fonte única versionada de skills/MCPs — as 17 skills
operacionais exclusivas de `%APPDATA%\devin\skills` vivem só na máquina local
(risco de perda). Recomendações herdadas da T06 permanecem válidas: versionar ou
registrar inventário formal; resolver `impeccable-design` sem SKILL.md; validar
runtime dos MCPs antes de declarar "funcional".

## 4. Ressalvas

- **R1 — rotação de segredos segue P0 humano:** `SECRETS-TO-ROTATE.csv` consolida
  nomes/locais; a execução (RB-SEC-DEVSTACK-2375 Fases A–E) exige host 116 +
  estações + janela de manutenção. Até lá, tratar credenciais dev como
  potencialmente comprometidas.
- **R2 — OmniRoute sem credencial:** `/v1/*` retornará 401 até D-R ser resolvida
  no dashboard. Upstream Ollama está pronto — o gargalo é só a API key.
- **R3 — `youthful_moser`:** container UP de origem não identificada nesta
  missão; verificar `docker inspect` antes de assumir benigno.
- **R4 — portas dev em `0.0.0.0`:** postgres/redis/meili/minio/litellm/ollama
  acessíveis na LAN a partir deste workstation (wslrelay). Mesma classe de risco
  do PEND-027 — recomendo allowlist de firewall ou rebind localhost.
- **R5 — Defender (D-Q):** servidor subiu sem a exclusão, mas o runbook segue
  necessário para estações onde o Defender intercepte `tsx watch`/`node.exe`.
- **R6 — `.claude/skills` drift:** composição mudou entre T06 e esta medição;
  qualquer inventário formal deve ser refeito no momento da versão.

## 5. Recomendação

1. Liberar **smoke/dev local** (servidor :3024 + containers) — ambiente responde.
2. **Não** declarar integração OmniRoute funcional até D-R (API key) — dependência humana de minutos no dashboard.
3. Manter **P0**: rotação RB-SEC-DEVSTACK-2375 + decisão sobre exposição LAN das portas dev + destino dos contextos `tcp://192.168.0.116:2375`.
4. Agente 00: registrar no inventário mestre os novos artefatos
   (`DIAGNOSTICO-DOCKER.md`, `SECRETS-TO-ROTATE.csv`, adendo do runbook :3024,
   reescrita de `OMNIROUTE-INTEGRACAO-LOCAL.md`) e a mudança de estado do
   ambiente; avaliar versionamento do inventário de skills/MCPs.
