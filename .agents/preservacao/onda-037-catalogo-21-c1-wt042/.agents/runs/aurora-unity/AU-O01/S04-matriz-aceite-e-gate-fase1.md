# AU-O01-S04 · Matriz de Aceite por Item/Onda e Gate Humano de Fase 1

- **Slot:** AU-O01-S04 · Executor: 01 — Ória · Modo DOC · 2026-12-04
- **Escopo:** critérios verificáveis por onda AU-O03..AU-O14 e o que exige autorização humana. Não é aprovação — é proposta de aceite para deliberação do 00/Silas.

## 1. Gate humano de Fase 1 (GATE A1) — condição de entrada de AU-O03

Antes de qualquer EXEC, o humano/orquestrador deve autorizar expressamente:

| # | Condição | Estado atual | Evidência |
|---|---|---|---|
| G1 | Fase 0 (AU-O01) encerrada com handoffs + parecer Silas | EM ANDAMENTO | este documento + handoffs AU-O01-S01..S04 |
| G2 | Fase 0.1 (AU-O02) baseline/inventário concluída (LEITURA) | NÃO INICIADA | depende de AU-O01 |
| G3 | Checklist de 100 itens enumerado individualmente OU deliberação formal aceitando reconciliação por faixas + 5 lacunas documentadas | **PENDENTE — BLOQUEADOR PARCIAL** | `S04-matriz-100-itens.md` §4 |
| G4 | ADRs de autoridade emitidos (tokens, tipografia, identidade) por AU-O01-S01..S03 | EM ANDAMENTO | slots paralelos |
| G5 | Ownership confirmado por arquivo para cada slot EXEC (matriz vigente vs texto do pacote — divergência "Agente 03"×"33-Célia") | **PENDENTE — decisão do 00** | `S04-owners-e-interseccoes.md` §1/§5 |
| G6 | Locks de outras missões verificados sem colisão de arquivos | VERIFICADO (baixo risco; voice-hub vizinho de devin-voz-b07) | §2 do doc de owners |
| G7 | Worktree/branch strategy para EXEC definida (pacote não cria worktree em Fases 0/0.1; EXEC exigirá) | NÃO DEFINIDA | lock AURORA §Base Git |
| G8 | Comandos reais de verificação confirmados (package.json: typecheck/lint/test:unit/build/test:visual) — sem inventar | PARCIAL | audit MODERNIZACAO-UI-ONDA-A §1 lista scripts reais; revalidar em AU-O02 |

**Regra de ouro do pacote:** "Antes de iniciar Fase 1, enumerar TODOS os 100 IDs individualmente com descrição real e dono. Não considerar itens não detalhados concluídos." → G3 é o único gate com risco de conteúdo; G5 é o de governança.

## 2. Matriz de aceite por onda (proposta verificável)

Cada onda EXEC herda o ciclo AUDITAR→…→CONSOLIDAR e exige: diff revisado por Tess, testes positivo+negativo+regressivo quando aplicável, evidência ANTES/DEPOIS arquivo:linha/SHA, handoff por slot, parecer independente Silas sobre SHA fixo. Critérios abaixo são **por onda**, derivados das tarefas do pacote `03`:

| Onda | Itens | Aceite mínimo verificável | Exige humano? |
|---|---|---|---|
| AU-O03 Fase 1A tokens | 1–2, 3–7, 11, 17 | tokens.ts duplicado migrado ao canônico **sem exclusão**; `color-utils.ts` criado com API estável e testes de equivalência; hex→CSS vars em voice-hub; varredura `[]` classificada por módulo; `semanticTokensValidator` integrado a CI **fail-closed** com baseline+exceções datadas | **SIM — GATE A1** |
| AU-O04 Fase 1B semânticos | 12–16, 19–20 | tokens sync/stale/offline+density definidos; escala z-index única com hierarquia; motion consolidado em `motion.ts`/tokens CSS; `prefers-reduced-motion` verificado | Não (gate = auditoria AU-O03) |
| AU-O05 Fase 2 cor/contraste | 21–24, 25–28, 29, 31–35 | contraste medido (não presumido) em Light+Dark nos estados hover/focus/active/selected; badges com indicador não-cromático; moduleThemes anti-rainbow; glows fora de dados operacionais; forced-colors com fallback | Não |
| AU-O06 Fase 3A tipografia | 36–45 | Sora/Inter/IBM Plex Mono aplicados por papel; font-feature-settings cv05/cv11/ss01; wrapping por contexto com acesso a truncados; métricas testadas | Não |
| AU-O07 Fase 3B geometria | 46–55 | sidebar/nav canônica, radius/spacing por token, page header padrão (piloto primeiro), safe areas móveis; teclado e breakpoints | Não |
| AU-O08 Fase 4A estados/contratos | 57–58, 63–66 | contratos canônicos Empty/Error/Loading/Stale com aria+reduced-motion; Input e Modal/Dialog/Drawer com API única + adaptador temporário; foco/escape/scroll-lock testados | Não |
| AU-O09 Fase 4B primitivos | 56, 59–62, 67–70 | Card/KPI/Table/Button/IconButton/Popover/Toast/ThemeToggle consolidados; consumidores migrados por lotes; tsc+lint+testes verdes por lote | Não |
| AU-O10 Fase 5 cards/superfícies | 71–78 | padrão de card em superfícies operacionais; KPIs sem glow; cards de integração refletem saúde real (sem simular); transparência/halos com contraste composto medido | Não |
| AU-O11 Fase 6 UX/fluxos | 79–88 | onboarding+⌘K integrados; erros de API acionáveis sem segredos; bulk ops com confirmação/idempotência; notificações/offline sem duplicidade | **ATENÇÃO:** coordenação NEXUS PRIME (Bloco J subordinado) — verificar locks antes de despachar |
| AU-O12 Fase 7 sweep a11y/motion | 89–98 | teclado/ordem de foco em rotas e overlays; contraste residual e forced-colors; reduced-motion integral; landmarks/live regions/nomes validados | Não |
| AU-O13 Fase 8 verificação visual | 99–100 | paridade Light/Dark por rota+breakpoint+zoom contra baseline AU-O02; DoD visual consolidado vinculando os 100 itens a evidência; build/PWA/assets verificados | Parcial — aprovação visual humana de telas prioritárias pode ser exigida (precedente ONDA-006/010) |
| AU-O14 Fase 9 auditoria/homologação | (todos) | matriz 1–100 sem lacunas **ou com deliberação formal das 5 lacunas**; ADRs confrontados com fonte normativa; commits+screenshots por item; recomendação final sem autorizar merge | **SIM — gate final humano** (homologação ≠ produção) |

## 3. O que NUNCA pode ser autoaprovado / exige humano em qualquer fase

- Merge/push/deploy/publicação/flags de produção — proibido sem autorização expressa (NO-GO global).
- Remoção de arquivos (`tokens.ts` duplicado, `src/index.css`, `luxury-tokens.css`, shells redundantes) — somente após prova de zero consumidores + gate (BIRTH ZERO/Z3 para destino Git).
- Alteração de marca/logo — asset sagrado (FONTE-DE-VERDADE, matriz-conformidade §B).
- Waivers/exceções de CI (semanticTokensValidator baseline, contraste borderline do CTA light — pendência já registrada em `matriz-conformidade-final.md` §C) — exigem dono+justificativa+expiração+decisão.
- Itens 8–10/18/30 — bloqueados até fonte original ou deliberação (G3).
- Qualquer item marcado `[x]` em checklist histórico de sessão — não é evidência; revalidar.

## 4. Estado deste documento

Proposta técnica de aceite — **não constitui aprovação**. Encaminhar ao Agente 00 para consolidação da onda AU-O01; deliberação dos gates G3/G5/G7 cabe ao orquestrador humano.
