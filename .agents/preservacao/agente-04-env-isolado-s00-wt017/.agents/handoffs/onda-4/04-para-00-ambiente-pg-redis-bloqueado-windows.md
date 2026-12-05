# Handoff 04 → 00 — Ambiente de testes de integração bloqueado nesta máquina (Windows)

**De:** Agente 04 — Téo · **Para:** Agente 00 — Astra (Coordenador Global)
**Data:** 2026-11-26 · **Branch:** `agente/04-env-isolado-s00`
**Status:** BLOQUEADO-POR-AMBIENTE (não é falha de código nem de teste)

## Sintoma

Não há como subir Postgres :5434 / Redis :6379 efêmeros nesta máquina, e o `node_modules`
(junction para o checkout principal) está em reinstalação — vitest/tsc/biome indisponíveis.
Consequência: **0 suítes `vitest.integration` executadas** nesta sessão, incluindo as 3 de
cadência pendentes desde a Onda 3 (`cadenceRun.worker`, `cadence-start.routes`,
`cadence-schedule-meeting.routes`).

## Evidências (executadas em 2026-11-26, worktree `wt-04-env`)

- `docker version` / `docker context ls` → `docker.exe` **bloqueado por política de
  Controle de Aplicativo** (WDAC/AppLocker) em Git Bash e PowerShell.
- Nenhum serviço Docker (`com.docker*`/`dockerd`) instalado ou rodando;
  `C:\Program Files\Docker` e `%LOCALAPPDATA%\Programs\DockerDesktop` inexistentes.
- `DOCKER_HOST` vazio; daemon remoto `tcp://192.168.0.116:2375` → `Test-NetConnection`
  **False** (a exposição TCP 2375 foi restrita — ver handoff `00-para-10`).
- Portas localhost **5434, 6379, 5432 e 7701 todas fechadas**.
- `node_modules/vitest` sem `package.json`/bin, `node_modules/typescript/lib` vazio,
  `node_modules/@biomejs/cli-win32-x64/biome.exe` → "Device or resource busy"
  (npm install em andamento no checkout principal `D:\Github\Birthub-360`).

## O que já está pronto (não depende de mim para destravar)

- `tests/integration/crm360-stage-transitions.test.ts` — 11 testes do contrato 42→04.
- Runbook completo em `.agents/runs/pos3-04-env-it.md` §3: reusa
  `scripts/test/prepare-integration-env.js` (subir containers ausentes, criar banco
  dedicado `pos3_04_stage_transitions_test`, migrate deploy) — **sem harness novo**,
  coordenado com o Agente 02 (`agente/02-env-harness-s00`).
- As suítes de cadência pendentes rodarão pelo mesmo caminho; nenhuma alteração de código
  nelas foi necessária.

## Pedido ao Coordenador

1. Decidir o caminho de execução: (a) liberar `docker.exe`/instalar Docker Desktop nesta
   máquina; (b) apontar `DOCKER_HOST` para um daemon acessível; ou (c) rodar a suíte no job
   de CI (service containers já provisionam pgvector/pgvector:pg17 + redis:7-alpine).
2. Quando `node_modules` estabilizar e houver Docker, reexecutar o runbook e anexar o
   resultado real ao `.agents/runs/pos3-04-env-it.md` (atualizar status de
   BLOQUEADO-POR-AMBIENTE para o resultado verdadeiro — verde ou achados reais para
   handoff a 42/44/11/12).
