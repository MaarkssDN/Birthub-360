# Donos e fronteiras — compose, nginx, Caddyfile e LGPD

> Formalização do item 09/15 da fila de 2026-12-14 (Agente 90 Hélio).
> Este documento **consolida** a propriedade já definida no `AGENTS.md`
> (roster §3 e mapa de propriedade §15); ele não cria donos novos nem
> redecide arquitetura. Em caso de conflito, o `AGENTS.md` prevalece.
> Não há `CODEOWNERS` no repositório: a fonte de propriedade é o
> `AGENTS.md`, e nenhum handle de GitHub é inventado aqui.

## 1. Mapa de donos (fonte: `AGENTS.md` §3 e §15)

| Área                           | Arquivos                                                                                                                                               | Dono                                                                          | Revisores / fronteira                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Compose                        | `docker-compose.yml`, `docker-compose.services.yml`, `docker-compose.opensource.yml`, `docker-compose.postgres-local.yml`, `docker-compose.qdrant.yml` | **93 Max** (Containers e Builds Docker)                                       | Serviços de observabilidade revisados pelo **95 Íon**; coordenação de infra do **90 Hélio** |
| Proxy atual (transitório)      | `nginx/nginx.conf`, `nginx/birthhub360.conf`                                                                                                           | **90 Hélio**                                                                  | Ver §3 — estado transitório até a rota Caddy                                                |
| Proxy decidido                 | `Caddyfile*` (hoje só `Caddyfile.oci`, histórico da OCI aposentada)                                                                                    | **90 Hélio**                                                                  | Ingress Helm em `charts/**` segue com **92 Kora**                                           |
| LGPD — governança/documentação | `docs/lgpd/**`, `docs/lgpd-base-legal.md`                                                                                                              | **07 Íris** (Privacidade e Governança LGPD)                                   | Retenção/expurgo: **15 Olavo**; scripts `scripts/lgpd/**` seguem a mesma governança         |
| LGPD — direitos do titular     | `src/features/lgpd/**`, `src/features/privacy/**`, `src/shared/services/dataSubject*.ts`                                                               | **08 Dora**                                                                   | Governança da 07 Íris acima                                                                 |
| Observabilidade                | `infrastructure/observability/**`                                                                                                                      | **95 Íon** (operação), **93 Max** (arquivo Compose), coordenação **90 Hélio** | Ver lote Uptime Kuma no §4                                                                  |
| Segredos nos arquivos acima    | variáveis referenciadas em compose/proxy                                                                                                               | **98 Safira** (custódia/rotação)                                              | Só nomes em documento/commit; valor nunca versionado                                        |
| CI/publicação                  | `.github/workflows/**`, `scripts/deploy/**`                                                                                                            | **94 Tess**                                                                   | Publicação/merge seguem o gate do §2                                                        |

## 2. Fronteiras e gates

- **Quem não é dono não edita.** Arquivo de outro dono: registrar o
  problema, informar o proprietário e abrir handoff (`AGENTS.md` §16).
  Nunca resolver conflito apagando a alteração de outro agente.
- **G4 (auditoria independente):** toda entrega nestas áreas passa pelo
  **09 Silas** antes de ser declarada concluída (`AGENTS.md` §40). O
  autor nunca aprova a própria entrega; novo SHA exige nova avaliação.
- **Publicação:** branch/PR/CI são operação da **94 Tess**, após G4
  aprovado no head exato e CI verde no mesmo head (skipped/neutral não
  é verde). Merge só por essa regra.
- **G7 (decisão humana do Marcelo):** produção/deploy real, custo
  acima de R$ 0,00, segredo/credencial real, dado real, exposição de
  serviço à LAN/internet, status page pública e qualquer recurso
  cloud/K8s real. Nada disso é autorizado por este documento.
- **Loopback é o padrão** para serviço interno publicado em compose
  (`127.0.0.1:<porta>`). Exceção LAN exige justificativa registrada no
  próprio arquivo e, para exposição real, decisão G7 por serviço.
- **Segredo:** compose/proxy referenciam variáveis; valor padrão
  conhecido (fallback) é achado de rotação da 98 Safira, não
  conveniência aceita. Documento e commit só citam nomes.

## 3. Estado transitório do proxy (nginx × Caddy)

Decisão vigente: **Docker Compose atual, Kubernetes adiado, Caddy
proxy**. Estado real do repositório em 2026-12-14: o proxy configurado
é **nginx** (`nginx/nginx.conf`, `nginx/birthhub360.conf`) e **não há
`Caddyfile` canônico** — apenas `Caddyfile.oci`, resíduo histórico da
OCI aposentada (DEVOPS-010). Divergência registrada pela 92 Kora
(item 14/15, D1).

Fronteira enquanto durar o transitório:

- `nginx/**` é o **estado atual** e continua sob o 90 Hélio; não é
  "legado morto" nem deve ser apagado sem a rota de migração.
- `Caddyfile.oci` é **histórico**: não é o Caddyfile canônico e não
  deve ser copiado como se fosse.
- A migração nginx → Caddy é rota futura própria (ADR de proxy +
  plano), sob o 90 Hélio, com G4; este documento não a executa nem a
  agenda. Ingress Helm (`charts/**`) não muda de dono por causa disso:
  segue com a 92 Kora.

## 4. Lote Uptime Kuma — conferência (loopback/admin/monitores/backup)

Conferido em 2026-12-14 contra o repositório; o lote **já existe** e
está conforme — nada foi duplicado:

| Requisito            | Estado real                                                                                                                               | Evidência                                                                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Só loopback          | ✅ `127.0.0.1:3003:3001`, perfil `tools` (opt-in), sem status público, sem `docker.sock`, `cap_drop: ALL`, `no-new-privileges`            | `docker-compose.services.yml` (serviço `uptime-kuma`)                       |
| Admin                | ✅ criado na primeira visita, senha forte no cofre do operador, sem variável de ambiente                                                  | `infrastructure/observability/UPTIME_KUMA.md`, `docs/deploy/README.md` §6.1 |
| Monitores sintéticos | ✅ checks internos mínimos (liveness/readiness/worker), sem credencial na URL, sem PII no nome, notificação só com serviço/estado/horário | `infrastructure/observability/UPTIME_KUMA.md`                               |
| Backup/restore       | ✅ volume `birthhub_uptime_kuma_data`, cópia consistente com serviço parado, restore destrutivo com confirmação, backup nunca versionado  | idem                                                                        |
| Donos                | 95 Íon (operação), 93 Max (Compose), coordenação 90 Hélio                                                                                 | idem                                                                        |

Complemento desta missão: o **ensaio sintético de backup/restore**
(dados falsos, sem tocar o volume real) foi acrescentado ao runbook
`infrastructure/observability/UPTIME_KUMA.md`. Expor a UI além do
loopback ou publicar status page continua exigindo decisão G7.

## 5. Demanda registrada — lote A do item 15 (exceções LAN)

O mapeamento do 93 Max (item 15/15) encontrou 43 portas publicadas
nos composes: 10 em loopback e **33 sem bind (LAN) sem justificativa
registrada**, incluindo Postgres e Infisical. Decisão registrada lá:
lotes A+B **separados**, A antes de B.

- **Lote A (demanda para o lock de infra/compose):** aplicar bind
  `127.0.0.1` nos 33 mapeamentos ou registrar justificativa por
  serviço onde a LAN for intencional. Edição dos composes é do dono
  (93 Max) com coordenação do 90 Hélio e G4 do 09 Silas; manter algo
  exposto à LAN de verdade é decisão G7 do Marcelo por serviço.
  **Não executado nesta missão** — é frente própria, registrada aqui
  como fronteira para não se perder.
- **Lote B (rotação de senhas):** custódia 98 Safira + Marcelo,
  execução real é G7; fora do escopo deste documento.

## 6. Como propor mudança nestas áreas

1. Identifique o dono na tabela do §1 e trabalhe em clone/branch
   próprios, um lock por área.
2. Mudança de fronteira (trocar dono, expor porta, novo proxy) exige
   registro neste documento ou ADR, não só o diff.
3. Entregue com evidência verificável (validação executada ou
   declarada NÃO EXECUTADA) e handoff para o G4 do 09 Silas.
4. Publicação é da 94 Tess após G4 + CI verde no head exato;
   produção/custo/segredo real voltam ao Marcelo (G7).

## Revalidação MEFESTO 18/12/2026 (main viva `6bac264e…`)

Mapa conferido contra a main viva: arquivos citados existem
(`docker-compose*.yml`, `nginx/nginx.conf`, `nginx/birthhub360.conf`,
`Caddyfile.oci`, `infrastructure/observability/UPTIME_KUMA.md` já na
main — este PR só adiciona a seção de ensaio sintético) e os donos
seguem o `AGENTS.md` vigente. **Dedup:** donos/fronteiras vivem aqui
(#898); os inventários de containers/Caddy/K8s do #918 e o ADR-016 do
#896 são referência de estado, sem redefinir donos. D3 do #896 segue
pendente de operador/G7.
