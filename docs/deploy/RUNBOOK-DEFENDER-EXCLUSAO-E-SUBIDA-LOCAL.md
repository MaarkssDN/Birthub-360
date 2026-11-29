# RUNBOOK — Exclusão do Windows Defender + subida do servidor local (porta 3024)

- **PENDÊNCIA COBERTA**: PEND-025 — Servidor local :3024 — subir após exclusão Defender
- **ONDA**: ONDA-007 · Tarefa ONDA-007-T01 · Agente 93-Max
- **Data de criação**: 2026-11-28
- **Escopo**: ambiente de desenvolvimento local no Windows (Windows Defender / Microsoft Defender for Endpoint)

> ⚠️ **Atenção**: todos os comandos das seções 1–3 **exigem PowerShell como Administrador**.
> O agente automatizado não executa esses comandos; a execução é ação humana deliberada (dependência D-Q).

---

## 1. Estado atual conhecido (baseline 2026-11-28)

| Item | Estado observado |
|---|---|
| Proteção em tempo real do Defender | **Ativa** (`RealTimeProtectionEnabled = True`, `AntivirusEnabled = True`) |
| Exceções configuradas | **Não verificável sem admin** (`Get-MpPreference` → "Must be an administrator to view exclusions") |
| Listener na porta 3024 | **Nenhum** |
| Listener na porta 20128 | `node` (PID 33892) — provável OmniRoute/outro processo Node |
| Docker Desktop (Linux engine) | **Indisponível** (`docker ps` falha: pipe `dockerDesktopLinuxEngine` não encontrado) |
| Porta configurada em `.env` | `PORT=3024` |
| Script de dev | `npm run dev` → `tsx watch server.ts` |

---

## 2. Pré-requisitos

1. Abrir **PowerShell como Administrador** (botão direito → "Executar como administrador").
2. Confirmar elevação:

```powershell
([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
# deve retornar: True
```

3. Estar no repositório correto:

```powershell
cd D:\Github\Birthub-360
git rev-parse --abbrev-ref HEAD   # esperado: feat/squad-100-criacao-20261125
```

---

## 3. Passo 1 — Adicionar exclusões do Defender (ADMIN)

Executar **um único bloco** no PowerShell como administrador:

```powershell
# 3.1 Exclusão de caminho: todo o repositório (node_modules, .git, builds Vite, Prisma, etc.)
Add-MpPreference -ExclusionPath 'D:\Github\Birthub-360'

# 3.2 Exclusão de processo: node.exe (cobre npm run dev / tsx watch / vite)
Add-MpPreference -ExclusionProcess 'C:\Program Files\nodejs\node.exe'

# 3.3 (Recomendado) Exclusão de processo do npm CLI, se presente
$npmCmd = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
if ($npmCmd) { Add-MpPreference -ExclusionProcess $npmCmd }

# 3.4 (Opcional, apenas se Docker Desktop for necessário no futuro)
# Add-MpPreference -ExclusionPath "$env:LOCALAPPDATA\Docker" -ErrorAction SilentlyContinue
```

Notas:
- `Add-MpPreference` é idempotente para caminhos idênticos; repetir não duplica.
- Não é necessário (nem recomendado) desativar a proteção em tempo real globalmente.
- Se a política corporativa/GPO bloquear exclusões, o comando falhará com erro de acesso — nesse caso escalar ao admin de endpoint.

---

## 4. Passo 2 — Verificar exclusões (ADMIN)

```powershell
Get-MpPreference | Select-Object -ExpandProperty ExclusionPath
Get-MpPreference | Select-Object -ExpandProperty ExclusionProcess
```

**Critério de sucesso**: a saída deve listar `D:\Github\Birthub-360` e
`C:\Program Files\nodejs\node.exe`.

Se o resultado continuar vazio ou a consulta falhar com "Must be an administrator",
o PowerShell **não está elevado** — refazer a partir de um terminal admin.

---

## 5. Passo 3 — Subir o servidor de desenvolvimento

Em um terminal **normal** (não precisa ser admin) com Docker **não obrigatório** para o dev server:

```powershell
cd D:\Github\Birthub-360
npm run dev
```

Saída esperada (trecho):

```
Server running on http://localhost:3024
```

> Se o servidor exigir Postgres/Redis e os containers estiverem parados, verificar
> `docker ps`; para o smoke mínimo abaixo, endpoints `/health/live` e `/health/ready`
> respondem mesmo com dependências degradadas (ver `src/bootstrap/healthchecks.ts`).

Deixar o processo rodando em foreground (ou em background com `timeout: 0` no terminal do agente).

---

## 6. Passo 4 — Smoke test mínimo

```powershell
# Liveness — deve retornar HTTP 200
curl.exe -s -o NUL -w "%{http_code}" http://localhost:3024/health/live
curl.exe http://localhost:3024/health/live

# Readiness — HTTP 200 (ou 503 com corpo JSON indicando dependência down; registrar qual)
curl.exe http://localhost:3024/health/ready

# Versão/build info
curl.exe http://localhost:3024/health/version
```

**Critério de aceite da onda**: `GET /health/live` retorna **HTTP 200** em
`http://localhost:3024`, com evidência de saída anexada ao relatório da tarefa.

Verificação alternativa por socket (PowerShell):

```powershell
Test-NetConnection -ComputerName localhost -Port 3024 -InformationLevel Quiet   # True
```

---

## 7. Troubleshooting

| Sintoma | Causa provável | Ação |
|---|---|---|
| `npm run dev` trava/é morto silenciosamente | Defender ainda bloqueando `node.exe` em `tsx watch` | Repetir Passo 1/2; confirmar exclusão de **processo** (não só path) |
| `EADDRINUSE :3024` | Outro processo na porta | `netstat -ano \| findstr :3024` → identificar PID → `Get-Process -Id <PID>`; se for `node` órfão, encerrar |
| Porta 3024 ocupada por processo desconhecido | Conflito com outra app | Ver `.env` (`PORT=3024`) e `.claude/launch.json`; ajustar PORT somente com autorização |
| `docker ps` falha | Docker Desktop parado | Para dev server **não é bloqueante**; subir Docker Desktop se a tarefa exigir containers (ONDA-007-T02/T07) |
| `/health/ready` → 503 | Dependência (DB/Redis) indisponível | Verificar containers; documentar no relatório de smoke (T02) |
| Exclusão negada por GPO | Política corporativa | Escalar ao administrador de endpoint; **não** tentar contornar |

---

## 8. Reversão (remover exclusões)

Após o término do trabalho que motivou a exclusão (executar como admin):

```powershell
Remove-MpPreference -ExclusionPath 'D:\Github\Birthub-360'
Remove-MpPreference -ExclusionProcess 'C:\Program Files\nodejs\node.exe'
```

> Avaliar com o time de segurança antes de reverter: exclusões permanentes em
> diretórios de desenvolvimento são risco aceito apenas em estações dedicadas.

---

## 9. Estado verificado — 2026-11-29 ~00:50 (missão B360-AMBLOCAL)

O servidor **já está no ar** nesta estação — este runbook permanece válido para
subida em máquina limpa ou após reboot:

| Verificação | Resultado |
|---|---|
| Processo | `node.exe` executando `tsx watch server.ts` (PID varia; cwd `D:\Github\Birthub-360`) |
| `GET /health/live` | **200** `{"status":"ok",...}` |
| `GET /health/ready` | **200** — `database: connected`, `redis: disabled`, `storage: configured` |
| `GET /health/version` | **200** — `environment: development` |
| `GET /` | **200** — HTML Vite/React servido |
| Listener | `0.0.0.0:3024` |

Dependências satisfeitas no momento da verificação: Postgres container
(`birthhub_postgres`, `localhost:5434`) UP/healthy — ver
`docs/operations/DIAGNOSTICO-DOCKER.md`. Redis está `disabled` na config da app
(não bloqueia).

**Pendente inalterado:** exclusão do Defender (Passos 1–2) não foi executada —
requer PowerShell admin (D-Q). O servidor subiu mesmo assim nesta sessão;
manter o runbook para estações onde o Defender bloquear o `tsx watch`.

## 10. Referências

- `.env` → `PORT=3024`, `ALLOWED_ORIGINS`, `BETTER_AUTH_URL` (todos apontam para 3024)
- `server.ts` → `app.listen(PORT, '0.0.0.0')`
- `src/bootstrap/healthchecks.ts` → endpoints `/health/live`, `/health/ready`, `/health/version`
- `package.json` → `"dev": "tsx watch --exclude \".claude/worktrees/**\" server.ts"`
- ONDA-007: `PEND-025` (esta tarefa), `D-Q` (ação humana de exclusão Defender)
