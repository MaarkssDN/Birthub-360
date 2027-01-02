# Birth Hub 360 numa máquina EC2 (conta nova, banco vazio)

Sobe aplicação, PostgreSQL com pgvector, Redis e Caddy (HTTPS) com um comando.
Plano e custos: `docs/deploy/PLANO_AWS_CONTA_NOVA.md`.

## Antes

- Máquina `t3.small` (amd64), Ubuntu LTS, disco `gp3` de 40 GB criptografado, IP fixo.
- Portas 80 e 443 abertas. Acesso administrativo por Session Manager.
- Docker e o plugin Compose instalados (Compose v2.24+; o `app.env` opcional
  usa `env_file.required`, e os papéis usam `psql \getenv`, do PostgreSQL 16+).
- A máquina pode ser criada à mão ou pelo Terraform de
  `infrastructure/terraform/` (nó EC2 single-node, ainda rascunho PEND-184):
  este compose é o que roda dentro dela, não um segundo provisionamento.
  Qual é a superfície canônica de deploy é decisão do item C94 (90 Hélio).
- DNS: registro `A` de `birthub360.online` apontando para o IP fixo (no painel do registrador).
- Uns 2 GB de swap, porque a máquina tem só 2 GB de RAM.

## Imagem da aplicação

A máquina é pequena demais para o build. Publique a imagem no GitHub pelo workflow
**Publish Docker image** (`docker-publish.yml`, execução manual com o SHA aprovado) e use em
`APP_IMAGE` a tag daquele SHA. Se o pacote for privado, faça `docker login ghcr.io` no servidor
com um token só de leitura (`read:packages`).

## Instalar

```bash
git clone https://github.com/MaarkssDN/Birthub-360.git
cd Birthub-360/infrastructure/aws-single-node
bash gerar-env.sh
nano .env          # APP_IMAGE = tag sha-... aprovada (nunca latest) e, se houver, SMTP
docker compose up -d
docker compose ps
curl -fsS https://birthub360.online/health/ready
```

Ordem que o Compose segue: banco, papéis, migrations, permissões, aplicação, HTTPS.

## Primeiro usuário

1. Cadastre-se em `https://birthub360.online`. O primeiro cadastro cria a sua organização.
2. O login exige e-mail confirmado. Com SMTP configurado, clique no link recebido. Sem SMTP,
   confirme pelo banco, trocando o endereço:

```bash
docker compose exec db psql -U postgres -d birthhub \
  -c "UPDATE \"user\" SET \"emailVerified\" = true WHERE email = 'voce@exemplo.com';"
```

3. **Feche o cadastro:** tire o `#` das linhas indicadas no `Caddyfile` e rode
   `docker compose restart proxy`.

## Atualizar

```bash
git pull
nano .env          # nova tag em APP_IMAGE
docker compose pull app migracoes
docker compose up -d
```

As migrations rodam antes de a aplicação nova subir. Faça um snapshot do disco antes.

A imagem tem cerca de 7,5 GB. Depois de conferir a versão nova, apague as antigas com
`docker image prune -a`, senão o disco de 40 GB enche em poucas atualizações.

## Backup

Snapshot diário do disco pelo Data Lifecycle Manager da AWS, guardando 7. Snapshot
não substitui dump lógico do banco; antes de atualização e periodicamente:

```bash
docker compose exec -T db pg_dump -U postgres -d birthhub -Fc > birthhub-$(date +%F).dump
```

Guarde o dump e o `.env` fora do servidor (o `app.env`, se existir, com
`chmod 600`). Teste uma restauração antes de colocar dados reais.
Os logs dos containers têm rotação (10 MB × 3 por serviço) para não encher o disco.

## O que fica desligado

Filas, workers, o relay de eventos (`DOMAIN_EVENT_OUTBOX_RELAY`), ligações automáticas e o enxame.
Com o relay desligado, os eventos de domínio ficam guardados no banco sem serem processados. Ligue um de cada vez, no `.env`, só depois de a
aplicação estar conferida.
