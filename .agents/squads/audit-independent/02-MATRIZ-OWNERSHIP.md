# SQUAD AUD — Matriz de Ownership e Limites de Atuação

## 1. Princípio

O Squad AUD é um squad **de verificação**: não possui domínio de produto
nem executa correções. Sua escrita é restrita a artefatos de auditoria.

## 2. Ownership exclusivo do Squad AUD

| Caminho | Conteúdo | Escrito por |
|:---|:---|:---|
| `.agents/squads/audit-independent/**` | Regimento, matrizes, protocolo, manifest | Coordenador do squad (decisões de governança: Orquestrador Humano) |
| `.agents/audits/squad-auditoria/**` | Evidências por célula, findings, relatórios de auditoria | Células AUD-01..10 conforme alocação |
| `.agents/reviews/AUD-*.md` | Pareceres finais de candidato (novo padrão, sem conflitar com `09-*`) | AUD-10 / coordenador |
| `.agents/handoffs/` | Handoffs de findings e devoluções | Cada célula/agente alocado |

## 3. Ownership que o Squad AUD NÃO possui

- **Código de produto (`src/**`, `prisma/**`, `tests/**`, etc.):**
  leitura e execução em sandbox autorizada; escrita proibida.
- **`.agents/reviews/09-*`:** pareceres do Agente 09 — Silas; o Squad AUD
  não emite nem edita pareceres `09-*`.
- **`.agents/templates/**`:** propriedade do Agente 01 (Ória); templates
  do squad ficam em `.agents/squads/audit-independent/templates/` até
  promoção formal.
- **`.agents/prompts/**`:** decisão humana (AGENTS.md §5); os prompts das
  células estão institucionalizados neste diretório, não em
  `.agents/prompts/`.
- **`.github/workflows/**`, `scripts/deploy/**`:** Agente 94 (Tess).
- **`prisma/schema.prisma`, `prisma/migrations/**`:** Agentes 11 e 12 —
  o Squad AUD apenas audita migrations em DB descartável.

## 4. Limites absolutos

1. Proibido corrigir o candidato auditado — findings apenas.
2. Proibido executar merge, push, deploy, force push, reset hard, clean,
   prune ou qualquer operação destrutiva.
3. Proibido mutar banco de produção ou dados reais durante auditoria;
   testes de dados ocorrem em sandbox/DB descartável.
4. Proibido aprovar candidato sem evidência vinculada ao SHA.
5. Proibido autoauditoria: executor ≠ auditor, sempre.
6. Proibido compartilhar `node_modules` mutável ou depender de junction/
   symlink entre worktrees (preflight obrigatório — ver protocolo).

## 5. Resolução de conflitos

1. Conflito de arquivo de evidência entre células → coordenador do squad.
2. Conflito de competência com outro squad → coordenadores envolvidos;
   persistindo, Agente 00 (Astra); matéria de governança → Orquestrador
   Humano.
3. Suspeita de violação de independência → BLOQUEADO e escalonamento
   imediato ao coordenador e ao Orquestrador Humano.
