# ADR-016: Divergências entre o ADR de Kubernetes/Caddy e o repositório vivo

**Data:** 2026-12-14
**Status:** **REGISTRO DE DIVERGÊNCIAS — não redecide nada.** A decisão vigente
permanece: **Docker Compose atual, Kubernetes adiado, Caddy como proxy**
(Terra/IaC AWS adiado, nenhum recurso real). Este documento só confronta essa
decisão e o `ADR-011-k8s-helm-argocd-decisao.md` (DECIDIDO, 2026-11-15) com o
estado do repositório e registra onde os dois divergem, com rota de correção
sugerida. Nenhuma correção de artefato é executada aqui.
**Autor:** Agente 92 — Kora (Kubernetes, Helm e Orquestração)
**Origem:** Item 14/15 da fila de 15 itens, ID `MSG-20261214-0014`
**Base verificada:** `main` @ `604368e5cab577d5831b2ed565a35be1f0af9072`;
revalidado em 2026-12-18 contra a `main` viva
`6bac264e994de144cb49fcda162e58fd76b512d0` — D1, D2, D4, D5, D6 e D7
confirmadas como registradas; D3 segue **pendente de operador/G7**, sem
decisão neste registro.
**Escopo de propriedade:** este registro é documental. Correção de
`nginx/**`, `Caddyfile*` e `docker-compose*.yml` pertence ao dono de infra
(Hélio 90) — aqui é handoff, não edição. `charts/**` permanece sob Kora 92.

> Numeração: `ADR-016` é o próximo número após o maior em uso (`ADR-015`).
> As lacunas 004/007/008/009 não foram reutilizadas por poderem estar
> reservadas fora desta pasta (ex.: `docs/architecture/ADR-009-*` é citado
> pelo ADR-011). A colisão dos três `ADR-011-*` é a divergência D5 abaixo.

---

## 1. Método

Confronto por leitura do repositório na base acima: `docs/ADR/`, os 5
`docker-compose*.yml` da raiz, artefatos de proxy (`Caddyfile*`, `nginx/**`),
`charts/`, `infrastructure/archive/`, `infrastructure/terraform/`,
`docs/deploy/` e workflows que citam `charts/`. Só divergências são listadas;
o que está conforme aparece resumido na seção 3. Comportamento em runtime de
nenhum artefato foi validado.

## 2. Divergências

| #   | Divergência                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Evidência                                     | Severidade                                                                                                 | Rota sugerida (documental)                                                                                                                                                                                                                                                         |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **Proxy: a decisão vigente diz "Caddy proxy", o repositório executa nginx.** Não existe `Caddyfile` canônico nem serviço Caddy em nenhum compose da raiz (busca por `caddy\|nginx` nos 5 `docker-compose*.yml` = 0 ocorrências); o único Caddy é `Caddyfile.oci`, resíduo da OCI aposentada (DEVOPS-010). O proxy real configurado é nginx: `nginx/nginx.conf` se declara borda pública do app com rate-limit de borda, acompanhado de `nginx/birthhub360.conf`, `setup-nginx-ssl.sh` e `docs/deploy/AWS_HTTPS_SETUP.md` (nginx + certbot). `docs/operations/PRODUCTION_ARCHITECTURE.md` ainda trata o proxy como indeciso ("ex: Nginx, Caddy ou Traefik"). Não há ADR de proxy no repositório. | arquivos citados                              | **Alta** — decisão vigente sem artefato correspondente; quem seguir a decisão procura Caddy e não encontra | Registrar ADR de proxy (novo, sem redecidir: Caddy é a decisão) com plano de migração nginx→Caddy como rota futura; até lá, marcar `nginx/**` como estado atual transitório e `Caddyfile.oci` como histórico. Correção de artefato é do Hélio 90 (dono de `nginx/**`/`Caddyfile*`) |
| D2  | **`charts/README.md` contradiz o ADR-011.** O banner do README declara o chart arquivado/inativo (com encoding quebrado, acentos perdidos), mas o ADR-011 DECIDIDO, `docs/deploy/README.md` e `infrastructure/archive/README.md` dizem `charts/` **mantido ativo-não-deployado**, alvo do `cd-homolog.yml`.                                                                                                                                                                                                                                                                                                                                                                                     | `charts/README.md` (linha 1) × ADR-011 §8     | Média — um agente futuro pode tratar o chart como morto ou ressuscitá-lo sem critério                      | Corrigir o banner para "mantido, não-deployado (ADR-011)", corrigir o encoding e acrescentar o checklist de ativação que o ADR-011 §7 prometeu e não existe no README                                                                                                              |
| D3  | **Ambiente de produção contraditório entre documentos.** O ADR-011 §1 e `infrastructure/archive/README.md` afirmam "produção = AWS EC2 manual"; `docs/deploy/README.md` afirma "único ambiente ativo Local-First; todos os caminhos cloud formalmente desativados". Um dos dois está desatualizado. (O endereço citado nos documentos não é reproduzido aqui.)                                                                                                                                                                                                                                                                                                                                  | arquivos citados                              | **Alta** — honestidade de estado; afeta qualquer decisão de deploy/proxy                                   | Fonte única em `docs/deploy/README.md` com data de verificação; se a EC2 foi desligada, o ADR-011 ganha nota de supersessão parcial; se segue viva, o README corrige. Verificar o fato é ato do operador (G7)                                                                      |
| D4  | **Referências quebradas no inventário de deploy.** `docs/deploy/README.md` aponta `docs/deploy/oracle-cloud.md` (inexistente) e cita `docker-compose.oci.yml` como existente (inexistente — o próprio ADR-011 §1 registra que foi removido).                                                                                                                                                                                                                                                                                                                                                                                                                                                    | ausência confirmada dos dois arquivos na base | Média                                                                                                      | Corrigir a tabela/links ou marcar os itens como histórico removido                                                                                                                                                                                                                 |
| D5  | **Numeração de ADR colidida:** três arquivos `ADR-011-*` (Api-Versioning, k8s-helm-argocd, realtime-sse). Citar "ADR-011" é ambíguo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `docs/ADR/ADR-011-*` (3 arquivos)             | Baixa                                                                                                      | Renumerar dois deles ou adotar sufixo obrigatório nas citações                                                                                                                                                                                                                     |
| D6  | **Terraform presente apesar de "IaC AWS adiado":** `infrastructure/terraform/` com 11 arquivos `.tf` (VPC, compute, backend S3 etc.). Mitigante: o README declara "RASCUNHO NÃO APLICADO, nenhum apply/plan executado" — conforme no estado, divergente só na existência sem ADR que o autorize como rascunho.                                                                                                                                                                                                                                                                                                                                                                                  | `infrastructure/terraform/README.md`          | Baixa                                                                                                      | Registrar no ADR/índice como rascunho autorizado-não-aplicado; gatilho de ativação = decisão G7 do Marcelo                                                                                                                                                                         |
| D7  | **O `docker-compose.yml` canônico não sobe app nem Postgres** (só Redis, Meilisearch, MinIO, LiteLLM, Ollama; Postgres é remoto via `DATABASE_URL`, e o local é opt-in em `docker-compose.postgres-local.yml`). Documentos que dizem "Local-First via docker-compose" (ADR-011 §1, `docs/deploy/README.md`) omitem que o app roda fora do compose e o banco é remoto — divergência de descrição, não de funcionamento.                                                                                                                                                                                                                                                                          | `docker-compose.yml` (cabeçalho)              | Baixa                                                                                                      | Precisar a frase canônica nos dois documentos                                                                                                                                                                                                                                      |

## 3. Conformidades (resumo)

`k8s/` e `argocd/` arquivados conforme o ADR-011, com índice e caminho de
reativação; nenhum workflow de deploy automático (`cd-homolog.yml` é só
`workflow_dispatch` e se declara desativado; `visual-regression.yml` só cita
`charts/` em comentário); chart Helm íntegro como artefato (13 templates,
ingress sob Kora 92); nenhum recurso Kubernetes/AWS real criado por esta
frente.

## 4. Rota futura documentada

**Gatilhos objetivos para revisitar Kubernetes** (qualquer um exige decisão
G7 do Marcelo antes de recurso real):

1. Cliente enterprise exigindo Kubernetes/on-premise;
2. Necessidade comprovada de alta disponibilidade multi-réplica que o
   Compose não entrega;
3. Custo operacional do host único superando o de um cluster gerenciado.

**Caminho em etapas:**

1. Compose atual com o proxy decidido de fato implantado (D1 resolvido);
2. Chart `charts/birthhub-360` validado em CI (`helm lint`/`helm template` —
   lacuna registrada no ADR-011 §7, hoje inexistente);
3. Cluster efêmero de homologação, sintético, sem dado real;
4. ArgoCD reativado a partir de `infrastructure/archive/`;
5. Produção em Kubernetes somente com decisão G7.

**Papel do Caddy:** proxy de borda no estágio Compose. Na rota Kubernetes, o
ingress continua no chart (Kora 92); o Caddy não vira dependência de cluster
sem novo ADR.

## 5. Limites deste registro

- Não autoriza push, merge, deploy, criação de recurso AWS/Kubernetes nem
  custo acima de R$ 0,00. Publicação e merge seguem o fluxo vigente
  (publicação pela Tess 94; merge só pela regra 007, com G4 aprovado e CI
  verde no head exato).
- Não altera `docker-compose*.yml`, `Caddyfile*` nem `nginx/**` — correções
  de artefato são handoff ao dono de infra (Hélio 90).
- Fatos que dependem de verificação fora do repositório (D3) ficam marcados
  como pendentes de confirmação do operador, sem presumir o estado real.
