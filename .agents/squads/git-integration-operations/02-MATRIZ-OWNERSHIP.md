# SQUAD GIT — Matriz de Ownership e Limites de Atuação

## 1. Princípio

O Squad GIT opera sobre o repositório Git e a plataforma GitHub, mas
**não possui domínio de código de produto**. Sua escrita é restrita a
artefatos operacionais de integração e às ações Git expressamente
autorizadas.

## 2. Ownership exclusivo do Squad GIT

| Caminho | Conteúdo | Escrito por |
|:---|:---|:---|
| `.agents/squads/git-integration-operations/**` | Regimento, matrizes, protocolo, manifest | Coordenador do squad (decisões de governança: Orquestrador Humano) |
| `.agents/git-ops/**` | Autorizações, inventários, manifestos de preservação, dossiês por missão | Células GIT-01..10 conforme alocação |
| `.agents/runs/squads-auditoria-git-20261126/**` | Registros de runs e continuidade da ativação | Coordenador / células |
| `.agents/handoffs/` | Handoffs de integração e devoluções | Cada célula/agente alocado |

## 3. Ownership compartilhada com autorização

| Recurso | Proprietário | Interação do Squad GIT |
|:---|:---|:---|
| `.github/workflows/**`, `scripts/deploy/**` | Agente 94 (Tess) | GIT-07 valida checks; correção de workflow via Tess/handoff |
| `prisma/**`, `src/**` | Squads de domínio | GIT não edita; conflitos de merge retornam ao owner |
| `.agents/reviews/**` | Agente 09 (Silas) + Squad AUD | GIT apenas referencia pareceres; não emite |
| `.agents/MATRIZ_PROPRIEDADE.md` | Governança global | Edição somente por decisão humana |
| Branches/worktrees | Execução por missão | Operações Git somente com autorização registrada |

## 4. Limites absolutos

1. Proibido merge, push, PR, commit, deploy sem autorização específica
   registrada em `.agents/git-ops/` (template `AUTORIZACAO_GIT.md`).
2. Proibido force push, reset hard, clean, prune, exclusão de
   branches/worktrees/histórico sem autorização específica do
   Orquestrador Humano.
3. Proibido autoaprovação ou aprovação de candidato sem parecer AUD
   válido no SHA.
4. Proibido ignorar Quality Gates ou declarar CI verde sem run ID,
   conclusão e log reais.
5. Proibido commitar segredos, PII, dumps ou dados reais (§24/§27).
6. Proibido tratar autorização de PR como autorização de merge/deploy.
7. Proibido declarar release sem gate próprio de homologação.

## 5. Resolução de conflitos

1. Conflito de merge entre candidatos → GIT-04/GIT-08 → coordenador do
   squad → Astra; solução de conteúdo é do owner da branch, nunca do
   Squad GIT mascarando conflito.
2. Conflito de ownership de arquivo → `.agents/MATRIZ_PROPRIEDADE.md` +
   AGENTS.md §16.
3. Matéria de governança → Orquestrador Humano.
