# SQUAD 100 — Matriz de Ownership e Limites de Escrita

## 1. Princípio

O Squad 100 é transversal: seus agentes não possuem domínio de produto
permanente. A propriedade dos arquivos de produção permanece dos Squads
00–90. O Squad 100 escreve em arquivos de produto **somente** quando:

1. a missão despachada por 100 — Catarina autoriza explicitamente os
   caminhos; **ou**
2. um handoff formal do proprietário do domínio concede a intervenção
   para correção de falha.

## 2. Ownership exclusivo do Squad 100

Estes caminhos pertencem ao Squad 100 e podem ser escritos por seus
agentes conforme papel:

| Caminho | Uso |
|:---|:---|
| `.agents/prompts/100-production-recovery-quality/**` | Prompts mestres (somente decisões humanas) |
| `.agents/squads/100-production-recovery/**` | Regimento, protocolos, manifest |
| `.agents/runs/squad-100/**` | Backlog, registros de continuidade, evidências |
| `.agents/handoffs/squad-100/**` | Handoffs internos do squad |

Fora isso, escrita em código de produto exige autorização por missão.

## 3. Relação com Squads de domínio (resumo)

| Squad dono | Domínio | Interação do Squad 100 |
|:---|:---|:---|
| 00 | Governança, QA, LGPD | Escalonamento de governança; handoffs de bloqueio |
| 10 | Dados, schema, migrations, tenancy | Célula 06 diagnostica; correção de schema via 11/12 |
| 20 | Backend, APIs, filas | Célula 06 corrige serviços; contratos via 21 |
| 30 | Design System, UI base | Célula 07 valida a11y; baselines visuais via 33/34 |
| 40 | CRM | Células 01/02/07 corrigem falhas de CRM via handoff |
| 50 | Integrações/Bitrix | Célula 06 valida integrações; credenciais via 51 |
| 60 | Voz/Omnichannel | Células 02/07 corrigem falhas de voz via handoff |
| 70 | IA/Enxame | Células 01/02 corrigem falhas de IA via handoff |
| 80 | Mobile | Célula 07 corrige mobile via handoff |
| 90 | Infra, SecOps | Células 04/05/08 coordenam com 90–99 conforme caso |

## 4. Resolução de conflitos

1. Conflito de arquivo entre células do Squad 100 → 100 — Catarina decide.
2. Conflito entre Squad 100 e outro Squad → coordenadores envolvidos
   decidem; se não houver acordo, escala para 00 — Astra e, se necessário,
   ao Orquestrador Humano.
3. Nenhum agente do Squad 100 edita arquivo de outro Squad sem handoff
   ou autorização explícita — mesmo para "correção urgente".

## 5. Proibições absolutas

- Editar `AGENTS.md`, prompts de outros agentes ou regras globais.
- Mergear na `main`, fazer deploy, executar ações destrutivas sem
  autorização do Orquestrador Humano.
- Commitar segredos, dumps, PII ou dados reais desnecessários.
- Declarar correção validada sem evidência e sem parecer do Agente 09.
