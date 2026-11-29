# DIAGNÓSTICO — Docker daemon local (Windows)

- **Missão:** B360-AMBLOCAL-20261129 · pós-ONDA-007 (T07 reportou daemon DOWN em 2026-11-28 ~23:00)
- **Re-diagnóstico:** 2026-11-29 ~00:30–00:50 (-03:00), somente leitura — **nenhum restart de serviço executado**
- **Veredito atual:** daemon **NO AR** (mudança de estado em relação à ONDA-007)

---

## 1. Estado atual verificado

| Item | Evidência | Resultado |
|---|---|---|
| Engine Docker | `docker version` / `docker info` | Server **29.9.3**, driver `overlayfs`, `Docker Desktop` |
| Processos | `Get-Process` | `Docker Desktop` (5 PIDs), `com.docker.backend` (2), `com.docker.build`, `docker-agent`, `vmmemWSL`, `wslservice` — todos iniciados **2026-11-29 00:28:36+** |
| WSL | `wsl -l -v` | distro `docker-desktop` **Running** (WSL2) |
| Containers | `docker ps` | **8 containers UP**: `birthhub_postgres` (5434), `birthhub_redis` (6379), `birthhub_meilisearch` (7700), `birthhub_minio` (9000-9001), `birthhub_litellm` (4000), `birthhub_ollama` (11434, healthy, v0.40.18) + `youthful_moser` |
| Bind dos containers | `Get-NetTCPConnection` | portas publicadas em **`0.0.0.0`** via `wslrelay` (PID 29396) — acessíveis na LAN (ver §5) |
| Docker API local | `netstat`/probe | `localhost:2375` e `:2376` **fechadas** — daemon local **não** exposto em TCP |
| Contextos Docker | `docker context ls` | ativo `desktop-linux` (npipe); `default` → `npipe:////./pipe/docker_engine`; **`birthhub-remote` e `samsung` → `tcp://192.168.0.116:2375`** (i/o timeout — host remoto inalcançável/inseguro, PEND-027) |

## 2. Diagnóstico do estado DOWN observado na ONDA-007

**Sintomas registrados (2026-11-28 ~23:00, T02/T07):**
- `docker ps` falhava: `npipe:////./pipe/dockerDesktopLinuxEngine` inexistente
- Nenhum processo `com.docker.*`, `Docker Desktop`, `vmmemWSL` ou `wslservice` ativo
- Nenhum listener nas portas dos serviços (5434/6379/7700/9000/4000/11434)

**Causa provável:** o **Docker Desktop simplesmente não estava em execução** (aplicativo de usuário fechado ou nunca iniciado após boot), com a distro WSL `docker-desktop` parada — não há evidência de crash de serviço Windows (o Docker Desktop não roda como serviço de sistema dependente; é processo de sessão do usuário). A subida ocorreu ~00:28 de 29/11, provavelmente por ação humana ou inicialização automática tardia.

**Não provável:** falha de engine, corrupção de WSL ou problema de disco — o engine subiu limpo e todos os containers reportam `healthy` em ~14 min de uptime.

## 3. Comandos de recuperação (documentados — NÃO executados; daemon já está UP)

Se o daemon cair novamente, em ordem de menor para maior impacto:

```powershell
# 1. Subir o Docker Desktop (aplicativo de usuário — não exige admin)
& "C:\Program Files\Docker\Docker\Docker Desktop.exe"

# 2. Aguardar a engine (30–120s). Verificar:
wsl -l -v                                    # docker-desktop = Running
docker version --format '{{.Server.Version}}' # deve responder

# 3. Se o npipe do engine Linux não aparecer, garantir contexto correto:
docker context use desktop-linux
docker ps

# 4. Se persistir parado (engine travada): reiniciar o Docker Desktop pela bandeja
#    ou encerrar o processo e reabrir. NÃO usar 'wsl --shutdown' como primeira
#    opção — derruba todos os containers e a distro docker-desktop inteira.

# 5. Último recurso (impacto alto, janela combinada):
#    wsl --shutdown   # para TODAS as distros WSL
#    # reabrir Docker Desktop e aguardar engine
```

Diagnóstico adicional se a engine não subir:

```powershell
# Logs do Docker Desktop (somente leitura)
Get-Content "$env:LOCALAPPDATA\Docker\log\host\com.docker.backend.exe.log" -Tail 50
Get-Content "$env:LOCALAPPDATA\Docker\log\vm\*.log" -Tail 50 -ErrorAction SilentlyContinue
```

## 4. Estado dos serviços dependentes (verificado ~00:50)

| Serviço | Porta | Estado |
|---|---|---|
| Postgres (`birthhub_postgres`) | 5434 | UP healthy — `/health/ready` reporta `database: connected` |
| Redis (`birthhub_redis`) | 6379 | UP healthy (app reporta `redis: disabled` — app não está usando) |
| Meilisearch (`birthhub_meilisearch`) | 7700 | UP healthy |
| MinIO (`birthhub_minio`) | 9000-9001 | UP healthy |
| LiteLLM (`birthhub_litellm`) | 4000 | UP healthy |
| Ollama (`birthhub_ollama`) | 11434 | UP healthy — `/api/version` → `0.40.18` |
| App Birthub (`tsx watch server.ts`, PID varia) | **3024** | UP — `/health/live`, `/health/ready`, `/health/version` → **200** |
| OmniRoute (`node scripts/dev/run-next.mjs dev`, `D:\OmniRoute\OmniRoute`) | **20128** | UP — `/api/health` → **200** `{"status":"ok"}` |

## 5. Riscos remanescentes (não executados — registrados para deliberação)

1. **Exposição LAN dos serviços dev:** todos os containers publicam em `0.0.0.0` — Postgres 5434, Redis 6379, Meilisearch 7700, MinIO 9000/9001, LiteLLM 4000 e Ollama 11434 estão alcançáveis por qualquer host da LAN `192.168.0.0/24`, mesmo com 2375 fechado. É a mesma classe de risco do PEND-027, agora no próprio workstation. Mitigação sugerida (humana): firewall inbound do Windows limitando essas portas ao localhost/`127.0.0.1`, ou rebind para `127.0.0.1` nos composes.
2. **Contextos `birthhub-remote`/`samsung` → `tcp://192.168.0.116:2375`:** persistem configurados (i/o timeout hoje). Devem ser migrados para `ssh://` ou removidos — ação humana (PEND-027, Fase C do runbook RB-SEC).
3. **`youthful_moser`:** container adicional UP sem identificação clara no inventário do dev stack — verificar origem (`docker ps`/`docker inspect`) antes de assumir que é esperado.
4. Defender: proteção em tempo real ativa; exclusão de `D:\Github\Birthub-360`/`node.exe` **não verificável sem admin** (D-Q segue pendente — ver `docs/deploy/RUNBOOK-DEFENDER-EXCLUSAO-E-SUBIDA-LOCAL.md`).

## 6. Referências

- `docs/deploy/RUNBOOK-DEFENDER-EXCLUSAO-E-SUBIDA-LOCAL.md` — subida do servidor :3024
- `docs/operations/PREFLIGHT-AMBIENTE-WINDOWS.md` — checklist de ambiente
- `docs/security/DOCKER_API_2375_RISCO_E_MITIGACAO.md` + `infrastructure/security/DOCKER-REMOTE-DAEMON.md` — PEND-027
- `docs/security/runbooks/ROTATE_DEVSTACK_EXPOSED_SECRETS.md` — rotação dos segredos dev expostos
- Relatórios ONDA-007: `32-ONDAS-DE-EXECUCAO/ONDA-007/RELATORIO-ONDA007-T02.md`, `RELATORIO-ONDA007-T07.md`
