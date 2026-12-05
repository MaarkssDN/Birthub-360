# Handoff — Achados de infraestrutura: staging-rehearsal stub + ausência de backup automatizado

De: Agente 00 (orquestração B360-MISSAO-BIRTH-FORGE-001)
Para: Squad 90 — Hélio/Terra/Íon/Tess
Onda: BIRTH FORGE (pesquisa BF-O02–O07, modo LEITURA)
Status: ABERTO — requer avaliação e correção por owner
Prioridade: P0 (backup) / P1 (rehearsal stub)
Data: 2026-12-04

## Contexto

Durante a pesquisa dos 100 candidatos (modo estritamente LEITURA, zero mutações),
dois achados de infraestrutura preexistentes foram confirmados com evidência
arquivo:linha. Não foram corrigidos porque a missão FORGE não autoriza alteração
de código.

## Achado 1 — `scripts/deploy/staging-rehearsal.sh` é stub que reporta sucesso falso

- **Evidência:** `scripts/deploy/staging-rehearsal.sh` apenas ecoa mensagens de
  sucesso e sai com código 0 **sem executar nenhum passo real** de rehearsal.
- **Risco:** falsa sensação de cobertura de deploy/staging; qualquer gate ou
  checklist que invoque o script passa sem validar nada (falso-positivo de
  evidência operacional).
- **Recomendação:** implementar o rehearsal real ou remover/renomear o script
  (ex.: `staging-rehearsal.STUB.sh`) até haver implementação. Ownership provável:
  Squad 90 (deploy/infra) + Tess (CI).

## Achado 2 — Nenhum backup automatizado de Postgres/MinIO detectado

- **Evidência:** inventário BF-O01 (O01-CONSOLIDADO) e pesquisa BF-O05 (IDs
  71–76) não encontraram job agendado de backup (pg_dump, snapshots, WAL-G,
  etc.) em `docker-compose*.yml`, workflows CI ou `scripts/`. Deploy atual é
  EC2 única (`deploy-ec2.sh`) — ponto único de falha.
- **Risco:** perda total de dados de tenants em falha de disco/EC2; requisito
  LGPD de disponibilidade/continuidade.
- **Recomendação:** abrir item P0 no backlog de infra — definir estratégia
  (pg_dump agendado + retenção, ou snapshot EBS) com custo e restore testado.

## Evidências

- Relatórios: `.agents/birth-forge/reports/BF-O06-S04.md` (Coolify — seção
  "achado fora de escopo"), `.agents/birth-forge/O01-CONSOLIDADO.md`.
- Vereditos relacionados: candidato 90 Coolify classificado MONITORAR/P2
  justamente por escopo de plataforma; não é pré-requisito para corrigir os
  achados acima.

## Próximos passos

1. Squad 90 avalia e corrige o stub (ou remove) — commit via Tess.
2. Squad 90 propõe desenho de backup com RPO/RTO e restore testado.
3. Auditoria do Agente 09 (Silas) deve verificar correção quando entregue.
