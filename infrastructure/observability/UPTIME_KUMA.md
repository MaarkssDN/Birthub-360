# Uptime Kuma — operação interna

**Donos:** Agente 95 (Íon) pela operação de observabilidade; Agente 93 (Max) pelo
arquivo Compose; coordenação Agente 90 (Hélio).

O Uptime Kuma é uma ferramenta **interna e opt-in** na infraestrutura existente,
com custo incremental R$ 0. Ele não é status page pública, não substitui
Prometheus/Grafana/Loki/Tempo/Alertmanager e nenhuma rota da aplicação depende
dele.

## Subida e primeiro acesso

```bash
docker compose -f docker-compose.yml -f docker-compose.services.yml \
  --profile tools up -d uptime-kuma
```

- UI somente em `http://127.0.0.1:3003` (bind loopback).
- Na primeira visita, crie imediatamente o usuário administrador com senha
  forte guardada no cofre de segredos do operador. Não deixe uma instância nova
  aguardando o primeiro visitante.
- Não exponha a porta na LAN/internet e não publique status page sem decisão
  expressa separada, proxy autenticado e revisão do conteúdo exposto.
- Não monte `/var/run/docker.sock`. Monitorar HTTP não exige controlar o Docker.

## Monitores mínimos

Configure checks internos, sem credenciais na URL e sem nomes de clientes ou
dados pessoais no nome do monitor:

| Monitor | Alvo interno | Critério |
|---|---|---|
| App liveness | `/health/live` do processo da aplicação | HTTP 200 |
| App readiness | `/health/ready` do processo da aplicação | HTTP 200 |
| Worker | endpoint de health do worker, quando a topologia o expuser internamente | HTTP 200 |

Use o hostname interno da rede Compose/host conforme a topologia real; não
copie um endereço de produção para um ambiente local. Notificações devem conter
apenas serviço, estado e horário — sem payload, segredo, PII ou topologia
detalhada.

## Ponto cego declarado

Rodando no mesmo host que monitora, o Uptime Kuma não detecta a queda total
desse host nem da rede que o alcança. Ele prova checks sintéticos internos,
não monitoramento externo independente. Não contratar VPS para contornar isso
sem decisão financeira expressa.

## Backup e restore do volume

A configuração e o histórico vivem no volume `birthhub_uptime_kuma_data`.
Antes de backup/restore, pare o serviço para obter cópia consistente. Exemplo
com arquivo local fora do Git:

```bash
docker compose -f docker-compose.yml -f docker-compose.services.yml \
  --profile tools stop uptime-kuma

docker run --rm \
  -v birthhub_uptime_kuma_data:/data:ro \
  -v "$PWD:/backup" \
  alpine:3.21 tar czf /backup/uptime-kuma-data.tgz -C /data .
```

Restore é operação destrutiva sobre o volume de destino: confirme o ambiente,
preserve uma cópia do volume atual e só então extraia o arquivo em um volume
novo/vazio. Depois suba o serviço, confira login, monitores e histórico e
registre a evidência. Nunca versione o arquivo de backup: ele pode conter
configuração de notificações e segredos.

## Rollback

Pare/remova apenas o serviço e seus monitores/status internos. A aplicação não
depende do Uptime Kuma. Preserve ou apague o volume conforme a retenção
operacional decidida pelo operador; apagar o volume não é parte do rollback
automático.
