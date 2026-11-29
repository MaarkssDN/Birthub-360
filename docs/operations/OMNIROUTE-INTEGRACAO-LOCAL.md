# OmniRoute — Integração Local (Birthub 360)

> Status verificado em 2026-11-29 ~00:47 (missão B360-AMBLOCAL-20261129; revisa o
> levantamento de 2026-11-28 da ONDA-007-T03). Documento somente com fatos
> verificados; nenhum segredo é registrado aqui.

## Visão geral

OmniRoute é um proxy/router unificado de LLMs (endpoint compatível com OpenAI,
`http://localhost:20128/v1`). Existem **duas cópias no disco**:

| Caminho | Papel observado |
|---|---|
| `D:\OmniRoute\OmniRoute` | **Instalação ativa** — processo dev `node --max-old-space-size=8192 scripts/dev/run-next.mjs dev` (chunks Turbopack em `D:\OmniRoute\OmniRoute\.build\next\dev`) |
| `D:\AI-Tools\OmniRoute` | Cópia legada em disco (não é a que está servindo :20128 nesta sessão); `D:\AI-Tools` também contém `OmniRoute_tmp`, `omniroute.zip`, `claude-mem`, `headroom` etc. |

> O documento anterior citava `D:\AI-Tools\OmniRoute` como instalação ativa —
> **corrigido**: o servidor em execução nesta sessão roda a partir de
> `D:\OmniRoute\OmniRoute`. Confirmar o cwd do processo antes de depurar.

## Endpoints verificados (localhost:20128)

| Endpoint | Método | Resultado observado | Autenticação |
|---|---|---|---|
| `/` | GET | `307` → `/dashboard` | — |
| `/dashboard` | GET | `307` (redirect) | sessão do dashboard |
| `/api/health` | GET | `200` `{"status":"ok","timestamp":...}` — **verificado 2026-11-29 ~00:47** | **público** |
| `/api/status` | GET | `401` | requer auth |
| `/v1/models` | GET | `401` sem credencial | Bearer `sk-…` |
| `/v1/chat/completions` | POST | sem credencial válida: sem resposta útil | Bearer `sk-…` |

## Modelo de autenticação (fonte: `docs/openapi.yaml` do OmniRoute)

- Rotas `/v1/*` (inferência): `Authorization: Bearer <chave>` — chaves de inferência
  tipicamente `sk-…`, criadas no **Dashboard → API Keys** (exibidas uma única vez
  na criação).
- Rotas de gerenciamento: cookie de sessão `auth_token` ou Access Tokens `oma_live_…`.
- Header alternativo aceito em `/v1/me/*`: `x-api-key`.

## Estado atual (evidências 2026-11-29 ~00:47)

- Processo: `node` PID 19124 escutando `0.0.0.0:20128` (+ listeners locais 20131/20132 e pools 55320/55321), iniciado via `npm run dev` em `D:\OmniRoute\OmniRoute` (dois `bash.exe` pais + `esbuild.exe` ativos).
- Health: `GET /api/health` → `200 {"status":"ok"}`.
- Banco local: `C:\Users\Marcelo\.omniroute\storage.sqlite` (compartilhado entre as instalações; WAL ativo, modificado 2026-11-29 00:47).
  - `api_keys`: **0 registros** → **credencial de inferência ainda NÃO existe (D-R pendente)**.
  - `provider_connections`: **1** registro — `ollama-local`.
  - `usage_history`: 0.
- Dependência upstream: **Ollama agora UP** — container `birthhub_ollama` healthy em `localhost:11434` (`/api/version` → `0.40.18`), desde ~00:33 de 29/11 (ver `docs/operations/DIAGNOSTICO-DOCKER.md`). O provider `ollama-local` tem upstream utilizável; resta apenas a API key.
- Config: `C:\Users\Marcelo\.omniroute\server.env` contém variáveis internas
  (`JWT_SECRET`, `STORAGE_ENCRYPTION_KEY_VERSION`, `API_KEY_SECRET`) — **não ler/compartilhar valores**.
- `C:\Users\Marcelo\AppData\Roaming\omniroute\` existe (subdirs `server`, `supervisor`).

## Como subir (receita verificada)

```powershell
# OmniRoute (dev mode — terminal normal, sem admin)
cd D:\OmniRoute\OmniRoute
npm run dev
# Aguarda "Ready" — health check:
curl.exe -s http://localhost:20128/api/health   # esperado: {"status":"ok"}
```

Pré-requisito de upstream (somente se for usar o provider `ollama-local`):
Docker Desktop no ar + container `birthhub_ollama` healthy — ver
`docs/operations/DIAGNOSTICO-DOCKER.md` §3–§4.

## Credencial faltante (bloqueio humano — D-R)

**Declarado:** não existe API key de inferência. `storage.sqlite.api_keys` = 0 e
`/v1/*` responde `401`. Ação humana obrigatória:

1. Abrir `http://localhost:20128/dashboard` no navegador.
2. Em **API Keys**, criar uma chave `sk-…` (exibida uma única vez — copiar na hora).
3. Guardar em `.env` local **não versionado** (ver §Integração abaixo) — nunca commitar.

## Integração recomendada (após D-R)

Variáveis de ambiente (nunca commitar valores):

```bash
# .env local / ambiente do processo — NÃO versionar
OMNIROUTE_BASE_URL=http://localhost:20128/v1
OMNIROUTE_API_KEY=sk-...        # gerada em Dashboard → API Keys, uma única vez
OPENAI_API_KEY=$OMNIROUTE_API_KEY   # se o cliente usar SDK OpenAI
OPENAI_BASE_URL=$OMNIROUTE_BASE_URL
```

Exemplo de verificação (sem expor a key em logs):

```bash
curl -s -H "Authorization: Bearer $OMNIROUTE_API_KEY" http://localhost:20128/v1/models
```

Checklist antes de integrar:
1. Humano gera a key no Dashboard e a injeta via env.
2. Confirmar provider ativo: `birthhub_ollama` healthy (já verificado) ou configurar provider adicional no dashboard.
3. Executar `curl /v1/models` autenticado e registrar apenas o HTTP status como evidência.
