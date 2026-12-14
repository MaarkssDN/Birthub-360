# 92 Kora — Inventário Caddy/K8s e matriz de paridade Nginx → Caddy (preparação, somente leitura)

Data: 2026-12-11 · Despacho do Agente 00 (ação 1 do plano) · Onda 3 (Caddy) / estratégico (K8s, CloudNativePG)

## Base e limites desta entrega

- Fontes lidas: clone texto puro `repo-fase0` em `1370a4e9` (base declarada da Fase 0; a main andou desde então — reconferir os arquivos citados no SHA do lote antes de implementar), `CONSOLIDADO-FASE0.md`, `fase0/90-helio.md` §37, `fase0/10-mara.md` §43, `preparacao/78-orcamento-r0.md` (Onda 3).
- Somente leitura: nenhum arquivo do repositório foi editado, nenhum clone novo, nenhum serviço instalado ou iniciado, nenhum push/PR.
- **Gates NÃO EXECUTADOS** (nem Caddy, nem Nginx, nem Helm): isto é inventário e desenho de aceite, não prova de paridade.
- Produção segue NO-GO; troca de borda exige ordem separada do Marcelo.

## 1. Estado atual: três bordas versionadas, uma só viva

| Borda | Onde | Estado provado na leitura |
|---|---|---|
| Nginx EC2 | `nginx/nginx.conf`, `nginx/birthhub360.conf` | Borda documentada atual: estáticos do Vite + proxy para `127.0.0.1:3024`. Só `listen 80` versionado (`birthhub360.conf:6`); TLS/443 não está nestes arquivos — se existe na EC2, não está versionado aqui (verificar no Mapa item 28). |
| Caddy legado OCI | `Caddyfile.oci` (28 linhas) | Caminho OCI aposentado (`docs/deploy/README.md:42-43`). `http://{$DOMAIN::80}` (`Caddyfile.oci:5`): não prova HTTPS automático. Sem serviço Caddy em nenhum `docker-compose*.yml` (busca sem ocorrências). |
| Ingress Nginx do Helm | `charts/birthhub-360/` | IaC inativo, sem cluster (`charts/README.md:5,18-23`; ADR-011). `ingress.className: nginx`, host `birthhub-360.local`, TLS por secret placeholder (`values.yaml:52-72`). |
| Manifests avulsos + ArgoCD | `infrastructure/archive/k8s/`, `infrastructure/archive/argocd/` | Arquivados por decisão do usuário, ADR-011 (2026-11). Preservados, não são caminho de deploy. |

Conclusão do inventário: migrar para Caddy é **troca** da borda Nginx da EC2, não soma (confirma `78-orcamento-r0.md`: delta ≈ 0–0,1 CPU sobre o Nginx, ESTIMATIVA). Nunca rodar Nginx + Caddy públicos em paralelo, e não manter três bordas vivas se K8s voltar (`fase0/90-helio.md` §37).

## 2. Matriz de paridade Nginx → Caddy

Cada linha é um requisito do Caddyfile novo e um teste de aceite do lote. "Caddyfile.oci" mostra o que o legado já tem (quase nada).

| # | Comportamento atual (Nginx) | Evidência | Caddyfile.oci | Exigência no Caddy novo + teste de aceite |
|---|---|---|---|---|
| 1 | Escuta HTTP 80, `server_name _`, `server_tokens off` | `birthhub360.conf:6-8` | `http://{$DOMAIN::80}` | Domínio real + HTTPS automático (ACME) é o ganho da troca; sem domínio não há prova. Teste: certificado válido emitido/renovado em homologação, redirect 80→443, sem header `Server` com versão. |
| 2 | ACME challenge servido de `/var/www/certbot` | `birthhub360.conf:28-30` | e-mail ACME no bloco global (`Caddyfile.oci:2`) | Caddy dispensa certbot, mas exige storage de certificados persistente e com backup. Teste: restart do serviço não reemite certificado nem estoura rate limit da CA. |
| 3 | Rate limit geral 30 r/s por IP, burst 60 nodelay, status 429 | `nginx.conf:39,42`; `birthhub360.conf:14` | ausente | Caddy puro não tem rate limit equivalente no núcleo — pode exigir módulo/plugin ou ficar na aplicação durante a transição (`fase0/90-helio.md` §37). Decisão prévia obrigatória; não presumir paridade. Teste: flood sintético recebe 429 na mesma ordem de grandeza, IP legítimo não é punido. |
| 4 | Rate limit auth 5 r/s por IP, burst 10, só `/api/auth/` | `nginx.conf:40`; `birthhub360.conf:72-73` | ausente | Mesma decisão da linha 3, com zona mais restrita para auth (força bruta). O `authLimiter` da aplicação é segunda camada e permanece. Teste: rajada em `/api/auth/*` limitada antes da rota geral. |
| 5 | Teto de 20 conexões simultâneas por IP, status 429 | `nginx.conf:41,43`; `birthhub360.conf:13` | ausente | Equivalente a definir junto com a decisão de rate limit. Teste: conexões excedentes recusadas sem derrubar as existentes. |
| 6 | Estáticos do Vite + fallback SPA `try_files $uri $uri/ /index.html` | `birthhub360.conf:17-18,66-68` | ausente (proxy de tudo para `app:3000`) | Decidir: Caddy serve `dist/` com `try_files` equivalente ou tudo vai ao app (muda cache e carga). Teste: F5 e link direto em rota da SPA retornam 200 com `index.html`; asset inexistente não vira HTML silencioso onde hoje é 404. |
| 7 | `/sw.js` sem cache, headers de segurança repetidos | `birthhub360.conf:34-42` | ausente | `Cache-Control: no-cache, no-store, must-revalidate` só nessa rota. Teste: header presente em `/sw.js` e ausente nas demais rotas estáticas. |
| 8 | `/tools` e `/design-lab` via proxy autenticado, `private, no-store`, sem cache de proxy | `birthhub360.conf:47-63` | ausente | Mesmas rotas proxied, sem cache, header restrito. Teste: resposta sem sessão não vaza arquivo fora de `dist/`; header `private, no-store` presente. |
| 9 | Headers: X-Frame-Options SAMEORIGIN, nosniff, X-XSS-Protection **0**, Referrer-Policy, Permissions-Policy (geo/mic/camera negados) | `birthhub360.conf:21-25` | 4 headers, **sem Permissions-Policy** e X-XSS-Protection `1; mode=block` (divergente) | Reproduzir os 5 do Nginx, inclusive X-XSS-Protection `0` (valor moderno; o do legado está errado para paridade). Teste: diff de headers rota a rota (estática, `/api/`, `/sw.js`, `/tools`). |
| 10 | HSTS e CSP: **ausentes** nos dois arquivos Nginx | leitura integral dos dois `.conf` | ausentes | Não é paridade, é melhoria: entrar só com decisão explícita (HSTS é irreversível na prática para o domínio). Registrar como decisão separada, não embutir silenciosamente na troca. |
| 11 | Proxy `/api/`, `/api/auth/`, `/ws`, `/tools` → `127.0.0.1:3024`, HTTP/1.1, Upgrade p/ WebSocket | `birthhub360.conf:48,74,89,104` | `reverse_proxy app:3000` (upstream e porta do caminho OCI aposentado) | Upstream real da EC2 é `127.0.0.1:3024` (`deploy-ec2.sh:25` confirma `APP_PORT` 3024). WebSocket nativo no Caddy, mas provar. Teste: `/ws` conecta e mantém, `/api/` e `/api/auth/` respondem, upstream errado (3000) não é copiado do legado. |
| 12 | `Host`, `X-Real-IP`, `X-Forwarded-For` **anexando** (`$proxy_add_x_forwarded_for`), `X-Forwarded-Proto $scheme` | `birthhub360.conf:50-53` e repetições | `header_up` com `{remote_host}` — **substitui** a cadeia em vez de anexar | Ponto mais sensível da troca: a aplicação com `TRUST_PROXY=true` normaliza XFF tomando o primeiro valor (`src/bootstrap/security.ts:77-105`) e o Better Auth honra `x-forwarded-host/proto` para baseURL/trustedOrigins (`src/lib/auth.ts:311-313`). Cadeia errada quebra login ou falsifica IP de rate limit/auditoria. Teste: login/cadastro reais em homologação, IP registrado = IP do cliente, XFF forjado pelo cliente não vira identidade. |
| 13 | Timeouts: leitura 300 s, conexão 75 s em `/api/` e `/api/auth/` | `birthhub360.conf:83-84,98-99` | ausentes | Reproduzir timeouts equivalentes no `reverse_proxy` (chamadas longas de IA dependem disso). Teste: requisição sintética longa não é cortada antes de 300 s; upstream morto falha em tempo conhecido. |
| 14 | Log de acesso com IP, request, status, referer, UA e XFF | `nginx.conf:17-21` | log JSON em stdout (`Caddyfile.oci:8-11`) | Log JSON é ganho, mas definir campos e retenção sem segredos/PII além do necessário (LGPD). Teste: log não contém Authorization/cookie/query sensível; destino e rotação definidos. |
| 15 | Compressão: nenhuma diretiva gzip nos `.conf` lidos | leitura integral | `encode gzip zstd` | Ganho possível, não paridade: ligar com teste de que SSE/streaming e WebSocket não são bufferizados pela compressão. |
| 16 | Limite de corpo: nenhuma diretiva `client_max_body_size` (vale o padrão do Nginx, a confirmar na EC2) | leitura integral | ausente | Definir limite explícito a partir dos uploads reais (planilha/documentos) em vez de herdar padrão implícito dos dois lados. Teste: upload no limite passa, acima retorna 413. |
| 17 | Admin/operacional: reload sem queda é procedimento do host | — | admin API padrão do Caddy não tratada no legado | Admin API só em loopback ou desligada; validação de config antes de reload; unidade/compose com restart policy. Teste: config inválida não derruba a borda vigente. |

## 3. Inventário K8s (por que continua fora)

- **Chart mantido como IaC inativo** (ADR-011, opção C parcial): `charts/birthhub-360/` v0.2.0, templates de deployment, worker-deployment, service (+preview), ingress, HPA (app e worker), PDB, migration-job (hook pre-install/pre-upgrade), configmap, secret, rollout. `replicaCount: 2`, worker 2 réplicas com `ENABLE_EMBEDDED_WORKERS: 'false'`, HPA 2–10 a 80% CPU/memória (`values.yaml:2,82-87,121-142`).
- **Sem cluster, sem prova**: nenhum cluster ativo registrado (`docs/deploy/README.md:42`); não há job de `helm lint`/`helm template`/kubeconform no CI (ADR-011 §8). O chart nunca foi exercitado contra cluster real nesta base — qualquer número de réplica/HPA é desenho, não medição.
- **Ingress defasado em relação à borda viva**: anotações Nginx com limit-rps 30 e limit-connections 20 (`values.yaml:62-63`), mas **sem a zona auth de 5 r/s** e sem as rotas especiais (`/sw.js`, `/tools`, fallback SPA) do `birthhub360.conf`. Se K8s voltar, a paridade da seção 2 vale também para o ingress — e decide-se Caddy como ingress controller **ou** proxy no host, nunca os dois mais o Nginx.
- **Valores que não podem ir como estão**: host `birthhub-360.local`, secret TLS placeholder, imagem com tag `latest` (`values.yaml:19,65,70`). Secrets vazios por desenho (`docs/deploy/README.md:71`).
- **CloudNativePG: DESCARTADO nesta arquitetura** (consolidado item 43; `fase0/10-mara.md` §43): exige cluster próprio + migrar o Postgres do Supabase para dentro dele (backup/PITR, failover, extensão `vector`, RLS) — quebra R$ 0 e tem o rollback mais caro. Só reabre com decisão estratégica de K8s self-hosted (ação 2 proposta: ADR de gatilho).
- **Dono na matriz**: 92 é dono de `charts/**` e `infrastructure/k8s/**` (`.agents/MATRIZ_PROPRIEDADE.md:136`), mas `infrastructure/k8s/` não existe mais — foi arquivado em `infrastructure/archive/k8s/`. A matriz aponta para caminho morto; formalizar dono do archive e dos órfãos abaixo.

## 4. Órfãos e donos a formalizar antes do lote (R4 da G4 Fase 0)

- `nginx/**` e `Caddyfile.oci`: sem dono explícito na matriz (`fase0/90-helio.md:50`). Proposta: 92 Kora + 93 Max executam, 90 Hélio coordena, 94 Tess nos scripts de deploy, 99 Vito revisa borda/segurança (CrowdSec só depois do Caddy, consolidado item 38), 13/96 conferem o impacto em auth/XFF (linha 12).
- `infrastructure/archive/k8s/**` e `infrastructure/archive/argocd/**`: dono a registrar (92 por afinidade com `charts/**`, ou 90).
- Dependência externa: Mapa item 28 (topologia worker/deploy versionada, healthcheck) — sem ele, não se sabe nem se o TLS da EC2 está versionado (seção 1).

## 5. Sequência proposta do lote Onda 3 (quando despachado)

1. Decisões prévias (seção 6) registradas pelo 00/Marcelo.
2. Clone nomeado autorizado pelo Marcelo (sugestão: `blueprint-3-caddy-kora-max`), uma frente por árvore, teto de agentes respeitado.
3. Caddyfile novo versionado + serviço (compose ou unidade do host) em porta/host de homologação, upstream `127.0.0.1:3024`, dados sintéticos.
4. Bateria de paridade = testes da coluna direita da seção 2, linha a linha, com evidência por linha (não "parece igual").
5. Gates do lote: validação de config do Caddy, testes de borda acima, typecheck/lint/build se tocar código, G4 do Silas no SHA exato. Publicação só pela regra vigente; merge e troca de tráfego são ordens expressas separadas.
6. Troca reversível: Nginx permanece instalado e pronto para retorno imediato durante a janela de observação; config/certificados antigos só saem depois dela.

## 6. Pendências e decisões

- **Do Marcelo** (via 00): autorizar clone/edição do lote quando a Onda 3 abrir; domínio real e e-mail ACME para a prova de HTTPS; HSTS/CSP entram na troca ou ficam para lote próprio; qualquer troca de borda em produção (ordem separada, produção NO-GO até lá).
- **Do Agente 00**: formalizar donos dos órfãos (seção 4); decidir a solução de rate limit de borda no Caddy (módulo/plugin × aplicação × manter Nginx como camada de limite na transição) — é a única linha da matriz sem equivalente direto; despachar ou adiar a ação 2 (ADR de gatilho K8s/CNPG).
- **Verificações que esta leitura não fez**: estado real da EC2 (TLS, `client_max_body_size` efetivo, versão do Nginx), main atual além de `1370a4e9`, licença do Caddy na tag exata (§15/R3 no despacho do lote; Fase 0 registrou Apache-2.0).

## Evidência

- Arquivo: `preparacao/92-caddy-k8s-inventario.md` (este).
- Base de leitura: `repo-fase0` @ `1370a4e9`, citações arquivo:linha nas seções 1–3.
- Gates: **NÃO EXECUTADOS**. Nenhum repo editado, nenhum push/PR, nenhuma instalação.
