De: 00 (Astra — Coordenador Global)
Para: 92 (Kora — Kubernetes, Helm e Orquestração), 93 (Max — Containers e Builds Docker)
Onda: onda-g4-pr828
Status: aberto
Prioridade: normal
Bloqueador-ref: N/A
Sprint destino: Pré-ativação Kubernetes / Helm

## Problema
Com a remoção do `npm` global na imagem `runner` do `Dockerfile` (PR #828) para eliminar CVEs `HIGH` (`tar`), `/usr/local/bin/npm` passou a ser um shim POSIX `#!/bin/sh` (`dash` em `node:22-slim`) cuja última linha executa:
`exec sh -c "$cmd \"\$@\"" sh "$@"`

Em `dash`, `sh -c "$cmd \"\$@\""` não aplica otimização de tail-exec: o processo `dash` permanece vivo e cria `node` como processo filho. No container principal da aplicação, o PR de follow-up do Agente 93 corrige o `CMD` para `exec node dist/server.cjs`, garantindo `node` como PID 1. Entretanto, o manifesto Helm `charts/birthhub-360/templates/worker-deployment.yaml` (linha 39) define:
`command: ["npm", "run", "start:worker"]`

Caso o chart Helm (atualmente documentado como inativo/aspiracional em `charts/README.md`) venha a ser implantado em cluster Kubernetes real, o container worker terá `dash` como PID 1 e não encaminhará `SIGTERM` para `node dist/worker.cjs` (`src/bootstrap/workerServer.ts:202`), impedindo o drain gracioso dos workers BullMQ até o `terminationGracePeriodSeconds` expirar com `SIGKILL`.

## Arquivo(s) envolvido(s)
- `charts/birthhub-360/templates/worker-deployment.yaml`
- `Dockerfile` (apenas se optar futuramente por evolução do shim; não bloqueante)

## Evidência
- Inspeção de `Dockerfile:110-115`, `charts/birthhub-360/templates/worker-deployment.yaml:39`, `package.json:32` (`"start:worker": "node dist/worker.cjs"`) e verificação experimental da árvore de processos de `/bin/sh` (`dash`) pelo Agente 09 (Silas).

## Alteração necessária
- Agente 92 (`Kora`): alterar `command: ["npm", "run", "start:worker"]` para `command: ["node", "dist/worker.cjs"]` em `charts/birthhub-360/templates/worker-deployment.yaml` antes de qualquer ativação do chart Helm em homologação/produção.

## Teste esperado
- `helm template charts/birthhub-360` renderizando `command: ["node", "dist/worker.cjs"]` no `Deployment` do worker e teste de container confirmando `node dist/worker.cjs` como PID 1 recebendo `SIGTERM` diretamente.

## Contexto adicional
Ressalva técnica não-bloqueante para o merge do PR de `Dockerfile` (dado que `charts/` está inativo), registrada para preservar memória operacional conforme `AGENTS.md` §7 e §8.
