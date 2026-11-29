# Preflight de Ambiente Windows — Checklist Operacional de I/O e Concorrência

**Revisão:** 2026-11-28 · **Origem:** skill `preflight-ambiente-windows` (sessões `tulip-christmas`, `magical-perch`, `notch-barnacle`) + ONDA-007-T05 (PEND-025) · **Escopo:** operações pesadas no Windows (subir servidor :3024, builds/testes longos, scans recursivos, cópias em lote).

> Execute **antes** de qualquer operação sensível a I/O. Cada item tem comando de verificação, critério de abortar e ação de reportar.

---

## 1. Windows Defender / Antivírus

**Por quê:** sem exclusão, cada `require()`/leitura de `node_modules` é escaneado; observado `zod`=22s, `express`=5min10s, `@prisma/client`=2min55s e boot de servidor >1h.

**Verificação (não exige admin para status, exige admin para exclusões):**
```powershell
Get-MpPreference | Select-Object RealTimeProtectionEnabled
(Get-MpPreference).ExclusionPath   # retorna "N/A: Must be an administrator" sem elevação
```

**Critério de abortar/reportar:**
- `RealTimeProtectionEnabled = True` **e** exclusões não puderem ser confirmadas → pendência **admin**. Não tentar contornar (sem elevação, `Add-MpPreference` falha com `0xc0000142`).
- Boot de `npm run dev`/`tsx watch` >10min sem log de erro → suspeitar de AV antes do código; medir `require()` primeiro (ver §6).

**Ação recomendada (executar SOMENTE com PowerShell como Administrador — humano):**
```powershell
Add-MpPreference -ExclusionPath 'D:\Github\Birthub-360\node_modules'
Add-MpPreference -ExclusionPath 'D:\Github\Birthub-360-worktrees'
```

## 2. Docker Desktop / Daemon

**Por quê:** testes de integração e containers `birthhub_*` (postgres:5434, redis, meilisearch, ollama, litellm, minio) dependem do daemon. Após reboot, Postgres pode levar **~25 min** de crash recovery até `healthy` — normal, não é travamento.

**Verificação:**
```powershell
docker ps --format "{{.Names}} {{.Status}}"
```

**Critério de abortar/reportar:**
- `failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine` → abrir Docker Desktop e aguardar o daemon responder (só abrir o app não basta).
- Container em `Restarting`/`unhealthy` por >30min (exceto crash recovery de Postgres) → coletar `docker logs <nome>` e reportar.
- Todos os 6 containers `healthy` antes de testes de integração.

## 3. MCPs e Serviços Locais

**Verificação:**
```powershell
netstat -ano | findstr LISTENING | findstr ":<PORTA>"   # ex.: 3024 (app), 5434 (postgres), 2375 (Docker API remota — risco P0 PEND-027)
Get-Process -Name node,tsx,esbuild,robocopy -ErrorAction SilentlyContinue | Select Id,CPU,@{n='WS_MB';e={[int]($_.WorkingSet64/1MB)}}
```

**Critério de abortar/reportar:**
- Porta-alvo (3024) já com listener inesperado → identificar PID e reportar antes de subir outra instância.
- Docker API `2375` escutando sem TLS → **não conectar**; é o risco PEND-027 documentado para rotação de segredos.
- MCP/serviço local que falha ao iniciar repetidamente → registrar no relatório; não editar configs fora do escopo.

## 4. Processos Concorrentes de Agentes / Sessões

**Por quê:** múltiplas sessões Devin/agentes em worktrees competem pelo mesmo disco e pelo Defender — causa raiz medida de timeouts em massa (`git status` ETIMEDOUT, npm travado).

**Verificação:**
```powershell
Get-Process node,tsx,esbuild,robocopy,powershell -ErrorAction SilentlyContinue |
  Select-Object Id,CPU,@{n='WS_MB';e={[int]($_.WorkingSet64/1MB)}},StartTime,Path |
  Sort-Object CPU -Descending
```

**Regras:**
- **Listar e reportar — NUNCA matar** processos de outras sessões/worktrees.
- Máximo **2–3 jobs pesados simultâneos** (6 workers de `git diff` saturaram o disco e causaram ETIMEDOUT).
- `tsx server.ts`/`devin.exe`/`language_server` em worktrees paralelos = concorrência esperada; incluir no relatório de preflight.

## 5. Disco, Espaço e I/O Saturado

**Verificação:**
```powershell
Get-PSDrive -PSProvider FileSystem | Where-Object {$_.Name -in 'C','D','E'} |
  Select-Object Name,@{n='FreeGB';e={[math]::Round($_.Free/1GB,1)}}
Get-Volume | Where-Object DriveLetter -in 'C','D','E' | Select DriveLetter,FileSystemLabel,@{n='FreeGB';e={[math]::Round($_.SizeRemaining/1GB,1)}}
```

**Critério de abortar/reportar:**
- Partições no **mesmo disco físico** não são redundância — verificar `Get-Partition` antes de confiar em "backup em outra letra".
- Disco USB/externo → I/O 5–10× mais lento; robocopy/`git status` em árvores de ~14k arquivos pode levar horas.
- Espaço livre <10% do volume → abortar escritas grandes e reportar.

## 6. Baseline de I/O (medir antes de prometer prazos)

```powershell
Measure-Command { node -e "require('zod')" }   # rodar dentro do repo
Measure-Command { node -e "require('express')" }
Measure-Command { node -e "require('@prisma/client')" }
```

**Critério:**
- `zod` **>5s** → ambiente degradado; reportar antes de prometer prazos.
- Qualquer pacote pequeno >30s → AV/IO saturado; seguir §1 e §4.
- Baseline saudável observado (2026-11-28, sessão ONDA-007-T05): `zod` ≈ **2,8s** — abaixo do limiar, apesar de Docker daemon indisponível e processos concorrentes ativos.

## 7. Timebox e Conduta sob Degradação

- Enumeração recursiva de `D:\Github` inteiro pode levar **7h+** — prefira medir primeiro nível ou `fd`/`robocopy /L` com filtros.
- Processar em **background** e reportar progresso parcial; nunca ficar mudo por horas.
- **Não declarar lentidão como bug do projeto** sem medir — o padrão observado foi sempre I/O/AV, não código.

## 8. Critérios de Abortar e Reportar (sinais de preflight falho)

Abortar a operação e reportar à sessão secundária quando:

- `git status` retorna **ETIMEDOUT** repetidamente.
- `npm install`/`npm ci` trava por **>30min** sem output.
- Escritas produzem arquivos de **0 bytes ou corrompidos** — verificar com SHA-256 após cópias grandes.
- Docker daemon indisponível **e** a tarefa depende de containers.
- Exclusão Defender pendente de admin **e** o boot de servidor é o objetivo da tarefa.

## Referências

- Skill base: `%APPDATA%\devin\skills\preflight-ambiente-windows\SKILL.md`
- Runbook complementar: skill `subir-servidor-birthhub-windows` (sequência Docker → containers → `npm run dev` :3024; fallback `SERVE_STATIC_DIST=true node dist-server-dev.cjs`)
- Riscos correlatos: PEND-025 (servidor :3024), PEND-027 (Docker API 2375 sem TLS)
- Histórico: sessões `tulip-christmas`, `magical-perch`, `notch-barnacle`
