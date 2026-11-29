# Docker Engine API remota 192.168.0.116:2375 sem TLS — Avaliação de Risco e Mitigação

**ID:** SEC-RISK-DOCKER-2375
**PEND:** PEND-027
**Criticidade:** 🔴 **Crítica** enquanto a porta estiver acessível na LAN; 🟠 **Alta residual** enquanto a rotação de segredos não for executada.
**Status:** Contenção parcialmente observada (ver §6); **rotação de segredos NÃO executada** — pendência em andamento.
**Data da avaliação:** 2026-11-28 (ONDA-007-T04, agente 98-Safira)
**Fontes canônicas:** `infrastructure/security/DOCKER-REMOTE-DAEMON.md`, `docs/security/runbooks/ROTATE_DEVSTACK_EXPOSED_SECRETS.md` (RB-SEC-DEVSTACK-2375), handoffs `.agents/handoffs/00-para-10-docker-2375-sem-autenticacao.md` e `15-para-00-rotacao-segredos-devstack-2375.md`.

---

## 1. Resumo executivo

O daemon Docker do host `192.168.0.116` (Docker Desktop 4.96.3, Windows/WSL2) expôs a **Engine API em TCP 2375 sem TLS e sem autenticação** na LAN `192.168.0.0/24`. A exposição foi confirmada ao vivo em 2026-11-10 e re-confirmada em 2026-11-14 (`curl http://192.168.0.116:2375/version` → HTTP 200, Engine 29.9.2).

A Engine API não autenticada concede controle total sobre o daemon: qualquer host que alcance a porta pode **criar containers privilegiados, montar volumes arbitrários do host, ler `Config.Env`/`Cmd`/`Entrypoint`/`Args`/`Healthcheck`/`Mounts` de todos os containers e, portanto, obter todas as credenciais do dev stack** (Postgres, Redis, Meilisearch, MinIO, LiteLLM, Langfuse, n8n, Superset, Casdoor, Infisical, LiveKit, Chatwoot, Plane, Grafana, Temporal, Flowise, Open WebUI, ClickHouse, Alertmanager — inventário completo no runbook RB-SEC §1).

**Estado atual (2026-11-28):** a porta está **inalcançável a partir deste workstation** — evidência nova nesta sessão (§6). Isso **não** equivale a fechamento formal: não foi possível confirmar se o daemon ainda publica `0.0.0.0:2375` no host nem se outros IPs da LAN são bloqueados. Além disso, **a rotação de segredos nunca foi executada** — credenciais lidas durante a janela de exposição (≥2026-11-10 a data de contenção efetiva) permanecem válidas.

---

## 2. Vetor de ataque

- **Protocolo:** HTTP plaintext sobre TCP 2375 (Docker Engine API v1.4x). Sem TLS → sem confidencialidade nem integridade; sem autenticação → qualquer cliente é admin do daemon.
- **Acesso requerido:** apenas alcançabilidade TCP na LAN `192.168.0.0/24` (ou qualquer rede que roteie até o host). Sem credenciais, sem exploit — é a superfície de administração exposta.
- **Precondição histórica:** exposta desde data indeterminada; documentada a partir de 2026-11-10 (auditoria técnica 2026-11-02 já registrava a conexão LAN autorizada pelo operador para dev).
- **Canais de vazamento de segredo (além de `Config.Env`):** o compose interpola `${VAR:-default}` **antes** de criar o container; valores resolvidos ficam visíveis também em `Config.Cmd` (`redis-server --requirepass <senha>`), `Config.Entrypoint`/`Args` (`superset-init --password`, `minio-init mc alias set`), `Config.Healthcheck.Test` (`redis-cli -a`) e strings de conexão (`DATABASE_URL`, `REDIS_URL`, `DB_CONNECTION_URI`, `dataSourceName`). O inventário do runbook cobre todos esses campos.

## 3. O que está exposto (impacto)

| Camada | Exposição |
|---|---|
| **Host/daemon** | Execução arbitrária de containers (incl. `--privileged`), escape para o kernel do host via mounts de `/`, leitura/escrita de volumes (Postgres data, Redis dump, MinIO, vaults). |
| **Credenciais dev stack** | ~25 classes de segredos em env/cmd/entrypoint/healthcheck/connection-strings (tabela RB-SEC §1). Inclui defaults fracos documentados (`prospector_pass`, `sk-birthhub-master`, `INFISICAL_ENCRYPTION_KEY` all-zeros, `LANGFUSE_*` literais no compose). |
| **Segredos de aplicação** | `BETTER_AUTH_SECRET`, `CREDENTIALS_ENCRYPTION_KEY`, `PII_BLIND_INDEX_KEY` **se** presentes em env/volume — confirmar no Passo 0. |
| **Dados** | Todo o conteúdo dos volumes (banco dev/teste, filas, índices, anexos) — potencial PII de dados de teste; tratar como exposição de dados se houver dados reais. |
| **Persistência** | Imagens e containers podem ser modificados/recriados; backdoors em imagens persistem após contenção da porta. |

**O que NÃO está exposto por este vetor:** a Engine API não dá acesso direto a outros hosts da LAN nem à internet — o raio de dano é limitado a quem alcança 2375 **e** ao que o daemon hospeda.

## 4. O que pode ser feito sem acesso admin (estado atual)

Verificado nesta sessão (2026-11-28) e em ONDA-009-T01 (mesma data):

| Ação | Requer admin? | Estado |
|---|---|---|
| `docker context ls` / `inspect` | Não | Contextos `birthhub-remote` e `samsung` ainda apontam para `tcp://192.168.0.116:2375` (plaintext, `TLSMaterial` vazio) |
| `curl http://192.168.0.116:2375/version` a partir deste workstation | Não | **Timeout/bloqueado** — `verify-docker-2375-restriction.sh --expect blocked` → exit 0; `Test-NetConnection` → False |
| Verificar se o daemon ainda publica 2375 **no host** | Sim (admin local) | Não verificável remotamente |
| Aplicar allowlist de firewall (`apply-docker-2375-allowlist.ps1`) | Sim (admin no host 116) | Pendente — script pronto |
| Migrar para `ssh://` / remover exposição | Sim | Pendente — depende de OpenSSH Server no host |
| Executar rotação de segredos (RB-SEC) | Acesso local/ssh ao host + estações | **Nunca executada** — depende de humano |

## 5. Plano de mitigação e fechamento (pós-rotação e definitivo)

Ordem obrigatória — **contenção antes de rotação** (rotacionar com a porta aberta só valida a rotação para o atacante):

1. **Contenção imediata (minutos, sem derrubar dev):** no host 116, PowerShell admin → `infrastructure/security/apply-docker-2375-allowlist.ps1 -AllowedIPs <IPs autorizados>`. Verificar de IP não autorizado: `verify-docker-2375-restriction.sh --expect blocked`; do autorizado: `--expect allowed` + `docker ps`.
2. **Fechamento definitivo (preferencial):** OpenSSH Server no host → docker context `ssh://usuario@192.168.0.116` (chave dedicada, **não** reutilizar `~/.ssh/Birthub360.pem`) → validar `docker --context <ssh> ps` → remover portproxy (`netsh interface portproxy delete v4tov4 listenport=2375`), regras órfãs e a flag "Expose daemon" do Docker Desktop → deletar contexts `tcp://` antigos.
3. **Rotação de segredos (janela de manutenção):** executar `docs/security/runbooks/ROTATE_DEVSTACK_EXPOSED_SECRETS.md` — Passo 0 (inventário via `docker inspect` cobrindo Env/Cmd/Entrypoint/Args/Healthcheck/Mounts) → Passo 2 (rotação ~25 classes, ordem postgres→redis→meili→minio→clickhouse→langfuse→litellm→overlays) → validação ± (§4/§5 do runbook). Atenções: credenciais literais do `docker-compose.opensource.yml` (langfuse) exigem edição coordenada; `INFISICAL_ENCRYPTION_KEY`/`N8N_ENCRYPTION_KEY` podem exigir re-cifragem; `CREDENTIALS_ENCRYPTION_KEY` segue grace period (`ROTATE_CREDENTIALS_ENCRYPTION_KEY.md`); backup do volume Postgres antes.
4. **Resposta a incidente:** revisar logs/auditoria do host na janela de exposição (Engine API não tem audit log próprio); se indício de acesso não autorizado → `docs/security/incidents/` + avaliar `DECIDE_GIT_HISTORY_REWRITE.md`.
5. **Demais portas na LAN** (5434, 6379, 7700, 9000/9001, 4000, 11434, 5435/6380): mesmo padrão de allowlist ou risco aceito registrado (DOCKER-REMOTE-DAEMON.md §Passo 3).
6. **Higiene de contexto local:** após migração, remover contexts `birthhub-remote`/`samsung` `tcp://` para evitar uso acidental de canal plaintext.

## 6. Evidências do estado atual (2026-11-28, sessão ONDA-007-T04)

| Verificação | Comando | Resultado |
|---|---|---|
| Daemon local | `docker ps` | Falha: `npipe:////./pipe/dockerDesktopLinuxEngine` não encontrado — Docker Desktop Linux indisponível |
| Porta local | `Get-NetTCPConnection -State Listen -LocalPort 2375` | Nenhuma escutando |
| Contextos Docker | `docker context ls` | `birthhub-remote`, `samsung` → `tcp://192.168.0.116:2375`; ativo `desktop-linux` |
| `DOCKER_HOST` | env check | Ausente neste shell |
| Conectividade ao host | `Test-NetConnection 192.168.0.116 -Port 2375` | **False** (TCP connect failed) |
| Script canônico | `verify-docker-2375-restriction.sh --expect blocked` | `BLOQUEADO (timeout)` — exit 0 |

Corrobora ONDA-009-T01 (mesma data): porta bloqueada a partir deste workstation — **hipótese não confirmável remotamente** (allowlist aplicada? host desligado? workstation fora da LAN?). O handoff `00-para-10` foi marcado "resolvido" em 2026-11-19 com base em verificação apenas deste workstation; o handoff `15-para-00` (rotação) permanece **em-andamento**.

## 7. Dependências humanas (não executáveis por agente)

1. **Operador no host 116:** executar Passo 0 (inventário) e Passo 1 (allowlist) ou Passo 2 (ssh://) de `DOCKER-REMOTE-DAEMON.md` — sem canal admin remoto (SSH/WinRM filtrados).
2. **Confirmação de contenção por outro IP da LAN** ou no próprio host (`netsh interface portproxy show all`, `Get-NetTCPConnection -LocalPort 2375`) — hoje só sabemos que está bloqueado *deste* IP.
3. **Janela de manutenção + propagação de `.env`** em todas as estações de trabalho/agentes.
4. **Decisão sobre valores compartilhados com homologação/produção** — se o inventário revelar isso, escala como incidente de credencial de produção.
5. **Coordenador (Agente 00):** se credenciais literais do langfuse forem confirmadas, autorizar edição de `docker-compose.opensource.yml` (arquivo compartilhado).

## 8. Critério de encerramento de PEND-027

- [ ] Porta 2375 inacessível de IP não autorizado **e** inacessível de forma definitiva (ssh:// ou remoção da exposição) — verificado de ≥2 IPs.
- [ ] Inventário Passo 0 executado e registrado (nomes de variáveis/campos, sem valores).
- [ ] Todos os segredos do inventário rotacionados com validação ±.
- [ ] `.env` propagados; `npm run test:integration` verde no workstation autorizado.
- [ ] Conclusão registrada em `15-para-00-rotacao-segredos-devstack-2375.md` §6.
