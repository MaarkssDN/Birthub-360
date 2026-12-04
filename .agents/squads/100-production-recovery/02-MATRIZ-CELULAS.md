# SQUAD 100 — Matriz das Dez Células

Cada célula é um trio **Investigador + Executor + Validador** com missão
especializada, critérios de convocação e protocolo de escalonamento.

| Célula | Nome | Investigador | Executor | Validador | Domínio |
|:---:|:---|:---:|:---:|:---:|:---|
| 01 | Código e TypeScript | 101 Rafael | 102 Helena | 103 Breno | `src/**`, TS, contratos internos |
| 02 | Testes Unitários e Integração | 104 Marina | 105 Caio | 106 Bianca | `tests/**`, Vitest, mocks |
| 03 | E2E e Regressão Visual | 107 Lucas | 108 Ester | 109 Otávio | `tests/e2e/**`, Playwright, baselines |
| 04 | CI/CD e GitHub Actions | 110 Frederico | 111 Valentina | 112 Miguel | `.github/workflows/**`, builds |
| 05 | Segurança e Multi-Tenancy | 113 Yasmin | 114 Samuel | 115 Laura | auth, RBAC, RLS, IDOR |
| 06 | Banco, Filas e Integrações | 116 Noemi | 117 Isabela | 118 André | Prisma, Redis, BullMQ, workers |
| 07 | Frontend, Mobile e Acessibilidade | 119 Renata | 120 Gustavo | 121 Celeste | React, rotas, WCAG 2.2 AA |
| 08 | Performance e Infraestrutura | 122 Daniel | 123 Priscila | 124 Felipe | Docker, serviços, observabilidade |
| 09 | Formatação e Qualidade Estática | 125 Teresa | 126 Vinícius | 127 Manuela | Biome, ESLint, formatação |
| 10 | Homologação e Release | 128 Beatriz | 129 Henrique | 130 Joana | prontidão, backup, rollback |

## Critérios de convocação

- **P0:** falha que bloqueia produção, segurança, dados ou pipeline
  principal → convocar trio completo imediatamente.
- **P1:** falha em jornada crítica ou gate de release → trio completo.
- **P2:** falha em cobertura, qualidade ou débito relevante → trio
  conforme capacidade.
- **P3:** dívida estética ou melhoria não bloqueante → agenda.

## Protocolo de distribuição

1. Catarina recebe demanda (Orquestrador Humano, Astra ou célula).
2. Classifica prioridade e domínio → seleciona a célula.
3. Despacha Investigador com modelo de missão (AGENTS.md §11).
4. Investigador entrega causa raiz → Executor recebe escopo autorizado.
5. Executor entrega correção → Validador confere.
6. Validador emite veredito → pacote vai ao Agente 09 (Silas).
7. Silas aprova → integração via coordenador da onda; rejeita → volta à
   célula com achados.

## Concorrência e ownership

- Máximo 3 executores simultâneos por célula; fila priorizada.
- Ownership de produto permanece dos Squads 00–90; Squad 100 escreve
  somente com autorização de missão ou via handoff ao proprietário.
- Conflito de arquivo entre células ou com outro Squad → Catarina
  decide e registra em `.agents/runs/squad-100/`.

## Registro de missões e evidências

- Missões e decisões: `.agents/runs/squad-100/`.
- Handoffs: `.agents/handoffs/onda-<n>/` ou `.agents/handoffs/squad-100/`.
- Pareceres: `.agents/reviews/` (template `PARECER_REVIEW.md`).
- Backlog de estabilização: `.agents/runs/squad-100/backlog.md`.

## Escalonamento

- Dentro da célula: Validador → Executor → Investigador (reprovação).
- Da célula para o squad: qualquer membro → 100 — Catarina.
- Do squad para fora: Catarina → 00 — Astra (governança) ou
  Orquestrador Humano (autoridade final, produção, destruição).
- Auditoria: sempre 09 — Silas antes de integração.
