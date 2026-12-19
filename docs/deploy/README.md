# Infraestrutura e deploy — índice operacional (fonte de verdade)

Donos e fronteiras de compose, nginx, Caddyfile e LGPD (quem pode tocar o
quê, gates G4/G7, estado transitório do proxy e lote Uptime Kuma):
[`DONOS_E_FRONTEIRAS_INFRA_LGPD.md`](DONOS_E_FRONTEIRAS_INFRA_LGPD.md).

Este arquivo é o ponto de entrada único para "qual é o caminho de deploy certo agora". O
repositório documenta **quatro** caminhos de infraestrutura/deploy diferentes, criados em épocas
diferentes; só um está de fato ativo hoje. Antes desta consolidação (ITEM-12), cada caminho
afirmava coisas diferentes sobre qual dos outros estava "ativo em produção" — `docs/deploy/
producao.md`, `charts/README.md`, `infrastructure/archive/k8s/README.md`,
`infrastructure/archive/argocd/README.md` e `infrastructure/
observability/RUNBOOK.md` ainda diziam "Render é o deploy ativo em produção", escrito **antes** do
commit `53c55ac` ("chore(infra): move a Central para modo local-first (#180)"), que congelou o
Render (`render.yaml` → `autoDeployTrigger: off`, comentário `LEGACY/FROZEN`) sem que essas outras
páginas fossem atualizadas. Esta página resolve essa divergência sem apagar o trabalho documentado
em cada caminho — cada um continua descrito no lugar de sempre, agora com o status real.

> **Decisão de Arquitetura e Deploy (2026-09-20): Transição para 100% LOCAL-FIRST.**
> Por decisão de produto, **Render, Neon, Cloudflare e qualquer caminho de produção em nuvem foram desativados por enquanto**.
> O Blueprint `render.yaml` foi retirado da raiz e arquivado em `infrastructure/archive/render.yaml.disabled`.
> O **único ambiente ativo, homologado e canônico** da plataforma é o **Local-First** (`docker-compose.yml`), operando Postgres local com pgvector, Redis local, LiteLLM, Ollama, Meilisearch e MinIO local.
>
> **Atualização (02/11/2026):** a produção roda, por enquanto, numa instância **AWS EC2** com deploy
> **manual, controlado e feito localmente pelo Marcelo** (`deploy-ec2.sh`, `deploy-ec2.ps1`,
> `deploy-aws.ps1`; procedimento em [`docs/operations/DEPLOY_EC2.md`](../operations/DEPLOY_EC2.md)).
> Não há nada a configurar na AWS nem workflow de deploy no GitHub Actions. O Cloudflare R2 não é
> usado; o workflow de backup do banco nunca rodou e foi removido por decisão do Marcelo (PR #181),
> então hoje não existe backup automático de produção. Estado de cada workflow: [`producao.md`](producao.md).

## 1. Caminho canônico por ambiente (estado real, 2026-09-20)

| Ambiente                                                 | Caminho canônico hoje                                                                                                                                              | Fonte de verdade                                                                                                                         | Status                                                                                                                                                                                                                                               |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Desenvolvimento e Execução (Canônico)**                | **Local-First (`docker-compose.yml`)** (Postgres+pgvector, Redis, Meilisearch, MinIO, LiteLLM, Ollama) + `npm run dev`                                            | [`docs/development/LOCAL_FIRST.md`](../development/LOCAL_FIRST.md)                                                                       | **Ativo e Canônico** — único ambiente operacional da Central no momento                                                                                                                                                                             |
| **Produção Cloud (Render + Neon + Cloudflare)**          | ~~Render monólito Express + worker, Neon Postgres, Cloudflare CDN/R2~~                                                                                              | [`docs/deploy/producao.md`](producao.md), [`infrastructure/archive/render.yaml.disabled`](../../infrastructure/archive/render.yaml.disabled) | **Desativado / Arquivado por enquanto** — Blueprint retirado da raiz para suspender auto-deploys                                                                                                                                                     |
| **Homologação Cloud**                                    | Nenhum ambiente cloud ativo. Workflows de CI/CD para nuvem suspensos                                                                                               | [`infrastructure/archive/k8s/README.md`](../../infrastructure/archive/k8s/README.md), [`charts/README.md`](../../charts/README.md) | **Desativado** — pipeline externo suspenso; `k8s/` e `argocd/` arquivados em `infrastructure/archive/` (ADR-011)                                                                                                                                                                                                           |
| ~~**Produção OCI (alvo descontinuado)**~~                | ~~Oracle Cloud Infrastructure self-hosted~~                                                                                                                        | Deletado em 2026-09-18                                                                                                                   | **Retirado (DEVOPS-010)** — histórico arquivado                                                                                                                                                                                                      |

## 2. Caminhos documentados — o que cada um é e seu status real

| #   | Caminho                                                    | Arquivos                                                                                                                                                                | Status                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Local-first (docker-compose)**                           | `docker-compose.yml`, `docs/development/LOCAL_FIRST.md`                                                                                                                 | **Ativo e Canônico** — único ambiente em execução e suporte ativo                                                                                                                                                                                                                                                                                                                   |
| 2   | **Render + Neon + Cloudflare** (monólito Express + worker dedicado) | `infrastructure/archive/render.yaml.disabled`, `docs/deploy/producao.md`, `docs/deploy/render.md`, `docs/deploy/worker-service-render.md`                               | **Desativado / Arquivado por enquanto** — blueprints preservados como referência; sem deploys ou tráfego de produção ativo em nuvem.                                                                                                                                                                                |
| 3   | **Kubernetes / Helm / ArgoCD**                             | `charts/birthhub-360/` (ativo-não-deployado); `infrastructure/archive/k8s/`, `infrastructure/archive/argocd/` (arquivados)                                                                                                                           | `k8s/`+`argocd/` **arquivados** por decisão do usuário (ADR-011, 2026-11) — manifests preservados no histórico/git e em `infrastructure/archive/`; `charts/` mantido como IaC não-ativo, alvo do `cd-homolog.yml`; sem cluster ativo                                                                                                                                                                                                                                                                                                              |
| 4   | **Self-hosted Oracle Cloud (Docker Compose + Caddy)**      | `docs/deploy/oracle-cloud.md`                                                                                                                                           | **Aposentado** — descontinuado conforme DEVOPS-010.                                                                                                                                                                                                                                                                                                                                  |

A plataforma opera exclusivamente no modo Local-First. Todos os caminhos de produção em nuvem (Render, Neon, Cloudflare, Kubernetes, OCI) estão formalmente desativados.


## 3. Healthcheck e readiness — já padronizado

Toda a aplicação (local, Render, OCI, k8s/Helm) usa os mesmos dois endpoints definidos uma única
vez em `server.ts`:

| Endpoint                              | Verifica                                                            | Usado por                                                                      |
| ------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `GET /health/live` (alias `/healthz`) | Processo no ar                                                      | `docker-compose.oci.yml`, `infrastructure/archive/k8s/api-deployment.yaml`, `charts/birthhub-360` |
| `GET /health/ready` (alias `/readyz`) | Conexão real com o banco (`SELECT 1`) — não só "processo respondeu" | `render.yaml` (`healthCheckPath`), Helm probes                                 |

Não há endpoint divergente (ex.: `/api/health`) usado por nenhum manifest/compose/blueprint da
aplicação hoje — o único `/api/health` citado em `docs/deploy/producao.md` §2.2 é um exemplo do
bug **já corrigido** (rota que não existia, corrigida para `/health/ready`). O worker dedicado
(`worker.ts`) expõe os mesmos dois endpoints numa porta interna própria (`WORKER_HEALTH_PORT`,
padrão `3006`).

## 4. Secrets — já padronizado, não versionado em nenhum caminho

- Local: `.env` (`.gitignore` cobre `.env*`, exceto `.env.example`/`.env.test.example`).
- Render: variáveis `sync: false` em `render.yaml`, preenchidas manualmente no dashboard — nunca
  hardcoded no blueprint.
- OCI: `.env.production` gerado e mantido só no servidor por `scripts/deploy-oci.sh`
  (`chmod 600`), nunca commitado — `.gitignore` cobre os formatos de dump/backup relacionados.
- Kubernetes/Helm: `values.yaml` mantém `secrets:` vazio por padrão de propósito (ver
  `charts/README.md`); segredo real só entraria via mecanismo externo (ex. Sealed Secrets/External
  Secrets), nunca versionado no chart.

Nenhuma mudança necessária aqui — auditado nesta consolidação (ITEM-12) e confirmado correto nos
quatro caminhos.

## 5. Rollback — onde está documentado cada caminho

| Caminho | Mecanismo | Documentado em |
| --- | --- | --- |
| Oracle Cloud (OCI) | `git checkout <commit anterior>` + `docker compose ... up -d --build app` via SSH — sem histórico de deploy versionado nem downtime zero garantido; migração não é desfeita pelo rollback | `infrastructure/observability/RUNBOOK.md` §6 "Rollback via Oracle Cloud (Docker Compose)" |
| Render | Dashboard → Deploys → "Rollback to this deploy"; sem API scriptável para commit específico; migração não é desfeita pelo rollback | `infrastructure/observability/RUNBOOK.md` §6 "Rollback via Render" |
| Helm (sem ArgoCD) | `helm history` / `helm rollback` — não reexecuta o hook de migração | `infrastructure/observability/RUNBOOK.md` §6 "Rollback via Helm"; `charts/README.md` |
| ArgoCD | `argocd app history` / `argocd app rollback` — reverte o `sync`, não o schema | `infrastructure/observability/RUNBOOK.md` §6 "Rollback via ArgoCD" |
| Manifests k8s avulsos (arquivados em `infrastructure/archive/k8s/`) | Sem histórico de release — reaplicar YAML de um commit anterior via `git show` + `kubectl apply` | `infrastructure/archive/k8s/README.md` §"Rollback" |
| Local (docker-compose) | `docker compose down` / restaurar volume nomeado / `git checkout` de um commit anterior + `npx prisma migrate resolve` quando aplicável | `docs/development/LOCAL_FIRST.md` |

Em todos os caminhos vale a mesma ressalva: reverter o deploy/release **não** desfaz uma migration
já aplicada ao banco. Uma migration destrutiva exige avaliação e, se necessário, migration de
compensação antes ou depois do rollback de código — nunca assumir que reverter o código também
reverte o schema.

## 5.1. Observabilidade em produção — status real (ACH-10-01)

`infrastructure/observability/RUNBOOK.md` é a fonte de verdade operacional para incidentes; este
índice só resume o estado atual para não divergir dele no futuro. Hoje **nenhum** dos dois
caminhos com tráfego real (Oracle Cloud, Render) tem Prometheus apontado — o stack completo
(Prometheus/Grafana/Loki/Tempo) só roda no ambiente local (`npm run infra:up`). Para a Oracle
Cloud, isso é uma decisão de escopo MVP explicitamente registrada, não um esquecimento — ver
`docs/deploy/oracle-cloud.md` §11 para o porquê (inclui uma barreira técnica real de autenticação
do endpoint `/metrics`) e `RUNBOOK.md` §8 para o gap na lista de lacunas conhecidas. Se este
resumo e o RUNBOOK/`oracle-cloud.md` voltarem a divergir, os arquivos de observabilidade
(`RUNBOOK.md`, `oracle-cloud.md`) prevalecem — corrija este resumo para bater com eles, não o
contrário.

## 6. Ambiente local reproduz o essencial da produção, sem exigir serviços desnecessários

`docker-compose.yml` sobe as dependências que a aplicação de fato usa hoje: Postgres+pgvector
(equivalente ao Supabase Postgres), Redis (opcional, `ENABLE_QUEUES`), Meilisearch (opcional,
`ENABLE_SEARCH`), MinIO (equivalente ao Supabase Storage/S3), LiteLLM e Ollama (IA local opcional).
Nenhum desses serviços é obrigatório para `npm run dev` subir — Redis/Meilisearch só passam a ser
necessários quando as respectivas flags (`ENABLE_QUEUES`/`ENABLE_SEARCH`) são ligadas, conforme
`docs/development/LOCAL_FIRST.md`. O verificador `node scripts/local-first/doctor.mjs` falha
explicitamente se algum endpoint de runtime apontar para um provedor cloud (Supabase, Neon, Render,
Railway, Vercel), evitando que o ambiente "local" acabe silenciosamente dependendo de produção.

## 6.1. Overlay opcional de ferramentas extra (`docker-compose.services.yml`)

Além do `docker-compose.yml` descrito acima, existe um **overlay opt-in**,
`docker-compose.services.yml` ("Ondas OS-3 a OS-7"), que define serviços adicionais que nenhuma
rota da aplicação depende hoje: Flowise, OpenWebUI, Qdrant, Superset, n8n, Chatwoot, Uptime Kuma,
Pocketbase e Plane. Ele **não substitui** `docker-compose.yml` nem `docker-compose.opensource.yml`
— é somado por cima, só quando alguém quer usar uma dessas ferramentas localmente:

```bash
docker compose -f docker-compose.yml -f docker-compose.opensource.yml -f docker-compose.services.yml up -d
```

Nenhum desses serviços entra em `docker-compose.oci.yml` (produção self-hosted) nem em
`render.yaml` — mesmo critério da seção 6: só passam a fazer parte de um caminho de deploy real
quando algum código da aplicação de fato depender deles, não só por existirem definidos aqui.
Flowise e OpenWebUI já têm um consumidor real (`src/lib/ai/gateway/providers/litellm.provider.ts`,
roteado por prefixo de modelo `flowise/...`/`openwebui/...`, configurado via `FLOWISE_URL`/
`OPENWEBUI_URL` em `src/config/env.ts`); os demais ainda não têm código de aplicação que os
consuma — rodá-los localmente é opcional e não afeta `npm run dev`.

### Primeiro acesso — Superset, Uptime Kuma, Pocketbase, Plane

Esses quatro não são consumidos pelo código da aplicação — são ferramentas internas que rodam ao
lado do CRM, cada uma com sua própria conta de admin:

| Serviço             | URL local                                       | Primeiro login                                                                                                                                                                                                                                                             |
| ------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Apache Superset** | http://localhost:8089                           | Não vem com admin pronto — rode uma vez `docker compose -f docker-compose.yml -f docker-compose.services.yml --profile tools run --rm superset-init` (aplica migrations + cria o admin via `SUPERSET_ADMIN_USERNAME`/`SUPERSET_ADMIN_PASSWORD` do `.env`) antes de acessar |
| **Uptime Kuma**     | http://127.0.0.1:3003                           | Serviço opt-in (`--profile tools`), somente loopback e sem status público; crie o admin imediatamente na primeira visita à UI (sem variável de ambiente). Runbook: `infrastructure/observability/UPTIME_KUMA.md` |
| **Pocketbase**      | http://localhost:8090/_/                        | Cria o admin na primeira visita à UI (sem variável de ambiente); serviço com `profiles: [tools, test]`, não sobe com `up -d` sem `--profile`                                                                                                                               |
| **Plane**           | http://localhost:3004 (frontend) / API em :8091 | Cria o workspace/admin na primeira visita à UI                                                                                                                                                                                                                             |

Nenhum desses quatro tem healthcheck confiável baseado em endpoint documentado oficialmente pelo
projeto upstream, **exceto** Superset e Pocketbase (`/health` e `/api/health`, confirmados na
documentação oficial de cada um) — Plane não define healthcheck nem no próprio
`docker-compose.yml` oficial do makeplane/plane, então não inventamos um aqui.

## 7. Para quem for reabrir um caminho cloud no futuro

Ver `docs/development/LOCAL_FIRST.md` ("Critério para voltar à produção"). Quando esse critério
for atingido, a escolha de arquitetura de produção definitiva é decisão de negócio — este índice
não a antecipa. Os quatro caminhos documentados na seção 2 continuam sendo o inventário de opções
já avaliadas/preparadas; nenhuma delas precisa ser reconstruída do zero.
