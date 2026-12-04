# SQUAD AUD — Matriz das Dez Células de Auditoria

Cada célula `AUD-NN` é uma função especializada de verificação. O código
da célula **não é um ID de agente oficial**: os executores das células são
agentes existentes (Squads 00–90 e 100) mobilizados pelo coordenador,
sempre distintos do executor da entrega auditada.

## 1. Coordenação

| Papel | Designação | Estado |
|:---|:---|:---:|
| Coordenador do Squad AUD | **PENDENTE DE RATIFICAÇÃO** — proposta: Agente 01 (Ória, QA/Governança e Aceite) ou designação direta do Orquestrador Humano | PENDENTE |
| Coordenação operacional interina | Agente 00 (Astra) — apenas para a missão de institucionalização | ATIVO (escopo limitado) |
| Gate final de onda/release | Agente 09 (Silas) — inalterado (AGENTS.md §40) | ATIVO |

## 2. Matriz de células

| Célula | Nome | Escopo de auditoria | Agentes habilitados (mobilizáveis) | Especialistas mobilizáveis (Squad 100) | Ownership de evidências |
|:---:|:---|:---|:---|:---|:---|
| AUD-01 | Arquitetura e contratos | Interfaces, dependências, ADRs, boundaries, compatibilidade de APIs públicas, migrations e acoplamento | 20 (Ciro), 21 (Zara), 22 (Hugo), 101 (Rafael) | 103 Breno | `.agents/audits/squad-auditoria/AUD-01/` |
| AUD-02 | Funcionalidades e jornadas | Critérios de aceite, regras de negócio, jornadas reais (não só UI), caminhos felizes/negativos/erro | 01 (Ória), 04 (Téo), 05 (Luma), 37 (Suri), 45 (Otto) | 104 Marina, 107 Lucas | `.agents/audits/squad-auditoria/AUD-02/` |
| AUD-03 | Segurança, RBAC, RLS e privacidade | Autorização, tenant isolation, segredos, PII, opt-out, AuditLog append-only, consentimento | 07 (Íris), 08 (Dora), 13 (Nilo), 96 (Nera), 97 (Rocco), 98 (Safira), 99 (Vito) | 113 Yasmin, 114 Samuel, 115 Laura | `.agents/audits/squad-auditoria/AUD-03/` |
| AUD-04 | Testes e regressões | Scripts reais, baseline, testes alterados, flakes, gaps; typecheck/lint/unit/integration/RBAC-RLS/E2E conforme escopo | 02 (Bento), 03 (Nina), 04 (Téo), 05 (Luma), 06 (Gael) | 104–106, 107–109 | `.agents/audits/squad-auditoria/AUD-04/` |
| AUD-05 | UX, UI, design e acessibilidade | Tokens, estados, contraste, teclado, foco, semântica, reduced motion, responsividade, regressão visual; preservar landing/login fora de escopo | 30 (Violeta), 32 (Ema), 33 (Célia), 34 (Ari), 35 (Mia) | 119 Renata, 121 Celeste | `.agents/audits/squad-auditoria/AUD-05/` |
| AUD-06 | Dados, Prisma e migrations | Schema, migrations, constraints, índices, transações, append-only; migrate deploy em DB descartável; proibir mutação de produção | 10 (Mara), 11 (Pietro), 12 (Vera), 16 (Cora), 18 (Ayla), 19 (Bruno) | 116 Noemi, 118 André | `.agents/audits/squad-auditoria/AUD-06/` |
| AUD-07 | Performance e resiliência | Latência, carga, filas, recursos, disponibilidade; baseline vs candidato em condições iguais; k6/ferramenta prevista; nunca carga em produção sem autorização | 16 (Cora), 17 (Remo), 23 (Pina), 24 (Ivo), 95 (Íon) | 122 Daniel, 123 Priscila | `.agents/audits/squad-auditoria/AUD-07/` |
| AUD-08 | Infraestrutura, dependências e isolamento | Build, runtime, ambiente e preflight: path real, lockfiles, node_modules, junction/symlink, env, portas, processos, schemas, Docker, leases | 02 (Bento), 90 (Hélio), 93 (Max), 94 (Tess), 95 (Íon) | 122 Daniel, 124 Felipe | `.agents/audits/squad-auditoria/AUD-08/` |
| AUD-09 | Governança, documentação e preservação | Ownership, autorização, handoffs, evidências, diff vs escopo, manifests/hashes, decisões, rastreabilidade, dados demo e autoria | 00 (Astra), 01 (Ória), 39 (Tina), 100 (Catarina) | 128 Beatriz | `.agents/audits/squad-auditoria/AUD-09/` |
| AUD-10 | Parecer final independente | Consolidar pareceres de todas as células necessárias; validar independência e SHA de cada evidência; reconciliar findings, gaps e waivers; emitir veredito | Coordenador do squad + revisor cruzado obrigatório (agente distinto de todos os auditores de célula) | 130 Joana | `.agents/audits/squad-auditoria/AUD-10/` + `.agents/reviews/` |

## 3. Regras de alocação

1. **Independência obrigatória:** o agente alocado à célula não pode ter
   participado da implementação do candidato auditado.
2. **Sem dupla função no mesmo candidato:** um agente não pode ser
   executor e auditor do mesmo candidato, nem auditar duas células do
   mesmo pacote quando isso comprometer independência.
3. **Alocação por risco:** o coordenador convoca apenas as células
   pertinentes ao escopo do candidato; a matriz de gates obrigatórios é
   definida no preflight de cada missão.
4. **Mobilização seletiva:** não despachar todos os agentes; convocar por
   célula e por missão, com registro em `.agents/runs/squads-auditoria-git-20261126/`
   e handoffs formais quando houver dependência real.
5. **Evidência por célula:** cada célula registra comando, exit code,
   log e artefato em `.agents/audits/squad-auditoria/AUD-NN/`; sem
   evidência, o item fica `NÃO EXECUTADO` ou `BLOQUEADO` — nunca verde.

## 4. Checklist comum a todas as células (do pacote institucionalizado)

- [ ] Identidade, independência e escopo confirmados.
- [ ] Candidato permanece imutável durante a auditoria.
- [ ] Evidências vinculadas ao SHA exato auditado.
- [ ] Riscos classificados (P0/P1/P2) com path/linha, reprodução,
      impacto, correção recomendada e critério de reteste.
- [ ] Nenhuma ação fora de escopo, destrutiva ou sem autorização.
- [ ] Findings devolvidos ao coordenador de auditoria — nunca correção
      informal.

## 5. Escalonamento

- Finding → célula → coordenador do Squad AUD.
- REPROVADO/BLOQUEADO → Agente 00 (Astra) para missão residual.
- Conflito de competência/governança → Orquestrador Humano.
- Fechamento de onda/release → Agente 09 (Silas) permanece obrigatório.
