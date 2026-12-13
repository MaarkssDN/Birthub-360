# Plano: Birth Hub 360 na conta AWS nova, com banco vazio

Situação: **aprovado pelo Marcelo em 2026-12-12** (opção A). Nada foi criado na AWS. Data: 2026-12-12.

## 1. Ponto de partida

- Conta nova no plano gratuito: US$ 200 em créditos, prazo até 12/06/2027.
- Quando o crédito acaba, o acesso termina e o banco vai junto.
- Banco vazio, montado pelas migrações do repositório. Nada vem da conta antiga.

## 2. Máquina e custo

Valores aproximados para Ohio (`us-east-2`). Conferir na calculadora da AWS antes de criar.

| Opção | Máquina | Total por mês (máquina + disco 40 GB + IP) | US$ 200 cobrem |
|---|---|---|---|
| **A (recomendada)** | `t3.small`, 2 CPU, 2 GB | ~US$ 22 | os 6 meses (~US$ 135) |
| B | `c7i-flex.large`, 2 CPU, 4 GB | ~US$ 69 | menos de 3 meses |
| C | `m7i-flex.large`, 2 CPU, 8 GB (igual à antiga) | ~US$ 77 | cerca de 2 meses e meio |

A opção A só serve com o conjunto mínimo de serviços (seção 3). Em teste local, parada e sem usuários, a pilha usou
cerca de 700 MB; sob uso real, 2 GB ainda **não foi comprovado**.
Se faltar, dá para trocar o tipo da máquina (parar, mudar, ligar) sem perder o disco.

## 3. O que sobe

| Serviço | Entra agora? |
|---|---|
| Aplicação (imagem do `Dockerfile`) | sim |
| PostgreSQL com `pgvector` e `pg_trgm` | sim |
| Redis | sim |
| Proxy com HTTPS (Caddy) | sim |
| Ollama, LiteLLM, Meilisearch, MinIO, Qdrant | não; entram se uma função precisar |

Sem MinIO, funções que guardam arquivos podem não funcionar. Verificar antes de liberar o uso.

## 4. Configuração da AWS

- Região Ohio, mais barata que São Paulo.
- Disco `gp3` de 40 GB **criptografado**.
- Firewall: portas 80 e 443 abertas; acesso administrativo só por Session Manager (sem porta 22).
- IMDSv2 obrigatório.
- IP fixo (Elastic IP), para o endereço não mudar ao religar.
- Alertas de orçamento em US$ 50, 100 e 150, criados antes da máquina.

## 5. Banco

- Dois usuários: o dono, usado só nas migrações (`DIRECT_URL`), e o da aplicação (`DATABASE_URL`),
  sem superusuário, sem `BYPASSRLS` e sem ser dono das tabelas. A aplicação recusa subir em produção
  se não for assim (`assertDbRoleIsLeastPrivilege`, em `server.ts`).
- `prisma migrate deploy` antes da primeira subida.

## 6. Segredos

Todos novos, gerados no próprio servidor e nunca gravados no repositório: senhas do banco e do Redis,
`BETTER_AUTH_SECRET`, `CREDENTIALS_ENCRYPTION_KEY`, `PII_BLIND_INDEX_KEY`.
Guardar uma cópia das chaves fora do servidor: sem elas, dados criptografados não se recuperam.
Chaves de integração (Bitrix, WhatsApp, IA, e-mail) entram depois, uma de cada vez.

Primeira subida com tudo que age sozinho desligado: `ENABLE_QUEUES=false`,
`ENABLE_EMBEDDED_WORKERS=false`, `SDR_COLD_CALL_ENABLED=false`, `SWARM_SCHEDULER_ENABLED=false`.

## 7. Backup

- Snapshot diário automático do disco, guardando 7.
- Um teste de restauração antes de pôr dados reais.

## 8. O que falta no repositório

1. `docker-compose` de produção com aplicação, banco, Redis e proxy. Hoje o `docker-compose.yml`
   não tem a aplicação nem o PostgreSQL.
2. Script que cria o usuário restrito do banco e suas permissões.
3. Exemplo de variáveis de produção, sem valores.
4. Instruções de instalação. `docs/deploy/producao.md` e `docs/operations/DEPLOY_EC2.md` descrevem o
   servidor antigo.
5. Regras no `.gitignore` para `*.pem` e `*accessKeys*.csv`, que hoje não são ignorados.


## 9. Ordem

1. Você aprova o plano e a opção de máquina.
2. PR com os arquivos da seção 8 e teste no seu computador.
3. Alertas de orçamento.
4. Máquina, firewall e IP, com sua confirmação do valor antes de criar.
5. Instalação, segredos, migrações e subida.
6. Domínio, HTTPS, primeiro usuário e verificação.
7. Backup automático e teste de restauração.

## 10. O que preciso de você

- Domínio: `birthub360.online` (já registrado).
- A conta nova logada no Chrome quando chegar a hora do passo 3.
- Decidir até o fim do período gratuito se passa para o plano pago.

Este plano contraria o "custo incremental R$0, produção NO-GO" registrado na passagem do Astra.
Aprová-lo muda essa decisão.
