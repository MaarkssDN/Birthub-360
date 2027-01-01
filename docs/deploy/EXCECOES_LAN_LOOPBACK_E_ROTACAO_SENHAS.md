# Exceções LAN ao loopback + plano de rotação de senhas (item 15/15)

> Mapa de exposição de rede dos composes, decisão de lotes e plano de rotação de
> senhas padrão/reutilizadas. Documento de análise e plano — **nenhuma alteração de
> compose/Dockerfile acompanha este arquivo**; a edição dos composes é do lock
> `birthub-360/infra-donos` (Hélio 90, item 09/15) e a rotação real de qualquer
> segredo é decisão G7 do Marcelo com custódia da Safira 98.
> Senhas aqui aparecem **só por nome de variável** — nenhum valor neste documento.
> Base do levantamento: `main` @ `604368e5cab577d5831b2ed565a35be1f0af9072`
> (14/12/2026). **Revalidado sobre a main viva
> `1f33402fe0bebce67c5015bde93a0886d5ff8511` (20/12/2026)**: parse YAML dos
> 7 arquivos compose abaixo + conferência por grep. Mudança desde a base:
> o alertmanager fechou para loopback (merge do #910) e entrou
> `ALERT_SMTP_PASSWORD` com fallback padrão — contagens abaixo já refletem a
> main viva.

## 1. Mapa de exposição (43 portas publicadas: 11 loopback × 32 LAN)

Padrão esperado: serviço local publica em `127.0.0.1` (loopback). Porta publicada
sem host no compose significa bind padrão do Docker (`0.0.0.0`), alcançável pela
rede local (LAN). O padrão loopback já é decisão consciente no compose principal
(comentário explícito em `docker-compose.yml:16`) e no teste pos3, mas **não foi
propagado** aos demais composes. Não é exceção desenhada — é inconsistência de
propagação: nenhuma das 32 exposições LAN tem justificativa registrada no arquivo.

### 1.1 Loopback ✅ (padrão correto, 11)

| Arquivo                                       | Serviço                      | Porta                                                                                           |
| --------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------- |
| `docker-compose.yml`                          | redis                        | `127.0.0.1:6379`                                                                                |
| `docker-compose.yml`                          | meilisearch                  | `127.0.0.1:7700`                                                                                |
| `docker-compose.yml`                          | minio                        | `127.0.0.1:9000`, `127.0.0.1:9001`                                                              |
| `docker-compose.yml`                          | litellm                      | `127.0.0.1:4000`                                                                                |
| `docker-compose.yml`                          | ollama                       | `127.0.0.1:11434`                                                                               |
| `docker-compose.services.yml`                 | uptime-kuma                  | `127.0.0.1:3003` (opt-in, admin na 1ª visita, sem status público — `docs/deploy/README.md:150`) |
| `docker-compose.opensource.yml`               | alertmanager                 | `127.0.0.1:9093` (fechado no merge do #910, revalidação 20/12/2026)                             |
| `tests/setup/docker-compose.pos3-02-test.yml` | postgres, redis, meilisearch | `127.0.0.1:5434`, `127.0.0.1:6379`, `127.0.0.1:7701`                                            |

### 1.2 Exceções LAN (sem bind, 32) — nenhuma justificada no arquivo

Quem usa, no estado atual: operador local (UIs) e a própria stack (APIs). Nenhum
caso evidente de cliente LAN. Controles existentes: autenticação própria de cada
ferramenta quando ela existe; nenhum firewall/proxy à frente no compose.

**`docker-compose.services.yml` — 19 mapeamentos LAN:**
flowise 3008, open-webui 3009, n8n 5678, temporal 7233, temporal-ui 8088,
superset 8089, casdoor 8000, **infisical 8200**, qdrant 6333+6334,
livekit 7880+7881+7882/udp, chatwoot 3005, pocketbase 8090, plane-api 8091,
plane-frontend 3004, faster-whisper 8001, kokoro-tts 8880.

**`docker-compose.opensource.yml` — 8 mapeamentos LAN (observabilidade/admin):**
langfuse-web 3001, otel-collector 4317+4318+9464, prometheus 9090,
grafana 3002, temporal 7233, temporal-ui 8233. (alertmanager 9093 saiu da
lista: loopback desde o merge do #910.)

**`docker-compose.postgres-local.yml` — 1 mapeamento LAN, o mais sensível:**
postgres `5434:5432` sem bind — **banco de dados alcançável pela LAN**.

**`docker-compose.qdrant.yml` — 2 mapeamentos LAN:** qdrant 6333+6334 sem bind
(duplica o qdrant do `docker-compose.services.yml`, também LAN).

**`scripts/test-env/docker-compose.test.yml` — 2 mapeamentos LAN:**
postgres e redis com porta de host via env obrigatória (`:?`), mas sem bind
loopback — ambiente de teste também exposto à LAN.

**Fora de compose:** o `Dockerfile` expõe 3024 (app atrás de proxy). Exposição do
app via proxy é a exceção legítima por desenho; as demais não têm essa justificativa.

> Correção de contagem: a análise preliminar desta frente (14/12/2026 00:20 -03)
> registrou 44 portas / 34 LAN por varredura de texto. A reconferência por parse
> YAML na retomada deu 43 portas / 10 loopback / 33 LAN; na revalidação sobre
> a main viva `1f33402f…` (20/12/2026), **43 portas / 11 loopback / 32 LAN**
> — vale o número do parse, reproduzível a partir dos 7 arquivos citados.

## 2. Decisão: lotes A e B **separados**, A antes de B

- **Lote A — fechar a exposição LAN.** Bind `127.0.0.1` nos 32 mapeamentos, ou
  justificativa registrada por serviço onde a LAN for intencional. Critérios:
  risco alto e imediato (postgres, infisical e prometheus na LAN), mudança
  mecânica e reversível, sem dependência de segredo, validável por parse/grep +
  CI. Fechar **não** depende de G7; **manter** algo exposto à LAN de verdade é
  decisão G7 do Marcelo, por serviço. A edição dos composes entra como demanda
  para o lock do Hélio 90 (item 09/15), sem colisão com esta frente.
- **Lote B — rotação de senhas padrão/reutilizadas** (plano na §3). Critérios:
  depende de custódia Safira/Marcelo, janela própria, risco de quebra de
  reconexão por serviço, irreversível na prática. Execução real = G7.
- **Por que separados:** juntar acopla uma correção mecânica de baixo risco (A) a
  uma operação sensível com custódia e janela (B); se B travar em decisão, A fica
  refém com o postgres exposto. Separados, A fecha a superfície primeiro e B roda
  depois já sem exposição LAN — inclusive reduzindo o risco da própria rotação.

## 3. Plano de rotação de senhas (só nomes — nenhum valor)

Inventário geral de segredos é do item 10/15 (Safira 98); aqui é só o recorte
operacional de rotação nos composes.

### 3.1 Fila prioritária: variáveis com fallback padrão no compose

Fallback padrão (`${VAR:-...}`, valor presente no arquivo e não reproduzido aqui)
significa senha conhecida por quem lê o repositório: se o ambiente não definir a
variável, o serviço sobe com ela. Ocorrências nos 7 composes (parse/grep):

| Variável               | Ocorrências | Observação                                 |
| ---------------------- | ----------- | ------------------------------------------ |
| `REDIS_PASSWORD`       | 12          |                                            |
| `APP_DB_PASSWORD`      | 12          |                                            |
| `POSTGRES_PASSWORD`    | 5           |                                            |
| `MIGRATOR_DB_PASSWORD` | 3           |                                            |
| `LANGFUSE_SECRET_KEY`  | 1           |                                            |
| `ALERT_SMTP_PASSWORD`  | 1           | entrou com o #910 (revalidação 20/12/2026) |

No lote B, além de rotacionar, o fallback deveria virar obrigatório (`:?`), para o
serviço não subir com senha conhecida quando a variável faltar.

### 3.2 Já obrigatórias (`:?`, sem padrão — corretas)

`CHATWOOT_SECRET_KEY`, `CLICKHOUSE_PASSWORD`, `FLOWISE_PASSWORD`,
`FLOWISE_SECRET_KEY`, `GRAFANA_ADMIN_PASSWORD`, `INFISICAL_AUTH_SECRET`,
`LANGFUSE_MINIO_PASSWORD`, `LANGFUSE_NEXTAUTH_SECRET`, `LIVEKIT_API_SECRET`,
`MINIO_ROOT_PASSWORD`, `N8N_PASSWORD`, `OPENWEBUI_SECRET`, `PLANE_SECRET_KEY`,
`SUPERSET_ADMIN_PASSWORD`, `SUPERSET_SECRET_KEY`. Para essas, rotação é
periódica/de custódia, sem urgência de padrão conhecido.

### 3.3 Ordem, reconexão, rollback, custódia

1. **Ordem proposta:** (1) banco — `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`,
   `MIGRATOR_DB_PASSWORD`, dependência de quase tudo, janela única; (2) redis —
   `REDIS_PASSWORD`; (3) `LANGFUSE_SECRET_KEY`; (4) obrigatórias por serviço,
   uma por janela.
2. **Dependência de reconexão:** cada rotação exige atualizar a fonte (custódia
   Safira, idealmente o Infisical do item 10/15) e reiniciar/reconectar os
   consumidores do mesmo compose antes de revogar a credencial antiga.
3. **Rollback:** manter a credencial anterior válida até a validação de reconexão
   passar; só então revogar.
4. **Custódia:** Marcelo + Safira 98. Rotação real só com G7 do Marcelo; este
   documento não autoriza nem executa rotação alguma.

### 3.4 Validação de reconexão sintética (procedimento — NÃO EXECUTADA)

Procedimento proposto, só com credencial falsa gerada na hora, sem dado real:

1. Subir o serviço alvo isolado, bind loopback, com credencial sintética inicial.
2. Conectar um cliente sintético e confirmar operação mínima.
3. Rotacionar para uma segunda credencial sintética na fonte.
4. Reconectar com a nova credencial e confirmar operação mínima.
5. Confirmar que a credencial antiga é recusada após a revogação.
6. Derrubar o ambiente sintético e descartar as credenciais falsas.

**Estado: NÃO EXECUTADA** nesta frente (exige subir container; carga da VM e
escopo documental). Prova fica para CI/ambiente aprovado, após o G4.

## 4. Limites e próximos passos

- Este documento não altera compose, Dockerfile nem código; não rotaciona segredo;
  não expõe nem fecha porta alguma por si só.
- Lote A: demanda de edição para o lock `birthub-360/infra-donos` (Hélio 90),
  com justificativa registrada por serviço que permanecer em LAN (G7 do Marcelo).
- Lote B: execução real somente com G7 do Marcelo e custódia Safira 98, na ordem
  da §3.3, com a validação sintética da §3.4 executada antes da primeira rotação real.
- Publicação deste documento segue o fluxo da fila: G4 do Silas 09, publicação
  pela Tess 94, merge somente pela regra 007.
