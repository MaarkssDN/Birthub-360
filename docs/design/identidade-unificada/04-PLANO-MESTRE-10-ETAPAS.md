# 04 — PLANO MESTRE UNIFICADO (ROADMAP ETAPAS 01–10)

**Missão 1 · Planejamento** · 2026-11-27 · Status: NO-GO
Substitui os planejamentos concorrentes (Aurora v3.2 isolado, ondas V2
1/3/4/transversais, Lotes 01–03 isolados). Reconcilia ondas e lotes
anteriores nas 10 etapas abaixo.

**Regras transversais a TODAS as etapas**:
- Sem merge/push/deploy/exclusão sem autorização expressa.
- Toda escrita em `src/` exige worktree exclusiva + ownership
  confirmado na MATRIZ_PROPRIEDADE + SHA completo registrado.
- Desenvolvimento pesado na nuvem; homologação local só sob
  coordenação do responsável Windows + squad de homologação.
- Parecer independente (Agente 09/Silas) antes de qualquer integração.
- Preservar: acessibilidade, segurança, funcionalidade e contratos —
  estética nunca justifica regressão funcional.
- Landing Page, Login e autenticação: **checkpoints específicos de
  aprovação visual** antes de qualquer alteração.
- Não modificar contratos de auth/RBAC/RLS/backend por motivo estético.

---

## ETAPA 01 — CONSOLIDAÇÃO FORENSE
**Status**: EM EXECUÇÃO (esta missão).

- **Escopo**: recuperação do conhecimento, inventário, preservação,
  eliminação de duplicidades documentais.
- **Responsáveis**: coordenação unificada + Squad 30 (Violeta) +
  Agente 33/Célia (DS) + Agente 00/Astra (governança).
- **Ownership**: `.agents/handoffs/`, `.agents/runs/`, `docs/design/`,
  `D:\PRESERVACAO\`.
- **Dependências**: acesso ao repo local (feito), manifestos SHA-256
  (verificados), Drive (BLOQUEADO — MCP indisponível).
- **Prioridade**: P0.
- **Riscos**: perda de conhecimento não documentado; working tree
  suja misturando frentes.
- **Entregáveis**: este conjunto `docs/design/identidade-unificada/`
  (00–06 + HTML), diagnóstico, inventários, matrizes.
- **Evidências**: SHAs verificados, manifestos, `git worktree list`,
  greps de consumidores.
- **Critérios de aceite**: todos os artefatos das 3 frentes localizados
  e classificados; nenhuma evidência inventada; pendências registradas.
- **DoD**: aprovação humana do diagnóstico + lista de decisões
  pendentes respondida ou escalada.
- **Rollback**: n/a (somente documentação).

## ETAPA 02 — ARQUITETURA VISUAL
**Escopo**: fonte de verdade, tokens oficiais, tipografia semântica,
reconciliação de CSS concorrentes (ver doc 02).
**Responsáveis**: Agente 33/Célia (dono tokens) + Agente 39/Tina (marca)
+ coordenação.
**Ownership**: `identidade-visual/**`, `src/styles/**`, `globals.css`.
**Dependências**: Etapa 01 concluída; TOKEN-AUDIT.md; FONTE-DE-VERDADE.
**Prioridade**: P0.
**Riscos**: duplicar tokens existentes; quebrar Tailwind `@theme`.
**Entregáveis**: L1–L6 implementados em worktree isolada; `--type-*`,
`--neon-*`, `--glass-*`, `--depth-*`, `--icon-3d-*`; proposta de gate
`verify:design-tokens`.
**Testes**: typecheck, lint, build, `verify:design-tokens` (novo),
contraste WCAG automatizado.
**Critérios de aceite**: zero hex fora da paleta canônica em arquivos
novos; todos os pares fg/bg ≥4.5:1; nenhum CSS concorrente como fonte
de paleta.
**DoD**: tokens documentados + gate verde + revisão do Agente 33.
**Rollback**: patch reversível; tokens novos não afetam V1 até wiring.

## ETAPA 03 — CONSOLIDAÇÃO DO DESIGN SYSTEM
**Escopo**: componentes V1/V2/V3, Icon3D v3.2, Motion System unificado,
matriz de componentes definitiva (doc 03 é a base).
**Responsáveis**: Agente 33 (componentes) + 35/Mia (motion) + 32/Ema
(estados) + 31/Noa (shell) + coordenação.
**Ownership**: `src/components/ui/**`, `src/components/icons/**`,
`src/lib/motion*`, `src/styles/*v2*` (fusão), `states/`, `charts/v2`,
`onboarding/v2`.
**Dependências**: Etapa 02 (tokens L1–L6).
**Prioridade**: P0.
**Riscos**: regressão visual em massa; perda de acessibilidade dos
componentes v2; `v2.a11y.test.tsx` órfão.
**Entregáveis**: DS único; Icon3D v3.2; motion fundido; matriz de
componentes classificada (P/R/A/RC/M/S/D) com evidência de uso;
feature flags reconciliadas (doc 03 §5–6).
**Testes**: suíte unitária de componentes, `v2.a11y.test.tsx` reconciliado,
typecheck, lint, build.
**Critérios de aceite**: nenhum componente V2 paralelo restante sem
decisão registrada; Icon3D com fallback; motion respeita
reduced-motion; flags com consumidores reais ou descontinuadas.
**DoD**: matriz completa + testes verdes + handoff ao Agente 09.
**Rollback**: preservação V2 em `D:\PRESERVACAO\V2-OUTRA-FRENTE\` +
`agente/33-componentes-base` intacta.

## ETAPA 04 — TELA PILOTO (CentralModulesHome)
**Escopo**: `CentralModulesHome` rota `/app/home` — prototipagem,
comparação e aprovação da identidade unificada ANTES de expandir.
**Responsáveis**: coordenação + Agente 32/Ema (IA/estados) + 33/Célia
(DS) + 34/Ari (a11y) + 35/Mia (motion) + 38/Nara (dashboards/KPIs).
**Ownership**: `src/features/home/**` (verificar rota real), componentes
consumidos.
**Dependências**: Etapas 02 e 03 (tokens + DS mínimo viável).
**Prioridade**: P0 — GATE de expansão.
**Riscos**: aprovação prematura sem evidências; escopo vazar p/ plataforma.
**Entregáveis**: 4 comparações (original / V2 / Aurora v3.1 /
unificada v3.2) em dark+light, desktop+tablet+mobile; matriz de
componentes aplicada; screenshots + axe-core + teclado + reduced-motion.
**Testes**: E1–E11 do plano v3.2 + jornadas autenticadas.
**Critérios de aceite**: aprovação visual humana EXPLÍCITA da tela
piloto; zero violações serious/critical no axe; contraste AA.
**DoD**: sign-off documentado + parecer Silas + GO para Etapa 06.
**Rollback**: flag `design.*` desliga a experiência unificada; V1 intacta.

### Planejamento detalhado da tela piloto

Comparar lado a lado:
1. **Interface original** — estado atual em produção/main.
2. **Componentes V2** — `ui/v2`, `states/v2`, `design-v2.css`.
3. **Aurora Glass v3.1** — implementação preservada (patch).
4. **Proposta unificada v3.2** — tokens L1–L6 + taxonomia 5 superfícies
   + Icon3D + tipografia semântica + motion operacional.

A tela piloto deve demonstrar: paleta Neon oficial, neon translúcido,
Aurora Glass, Icon3D, tipografia com menos branco, layout Bento
refinado, hierarquia visual, profundidade, indicadores operacionais,
estados funcionais, microinterações, dark+light, desktop+tablet+
mobile, acessibilidade, performance.

Pré-requisitos: fixtures de autenticação seguras (pendência técnica),
worktree isolada, dados demo isolados (B-06).

## ETAPA 05 — INFRAESTRUTURA VISUAL
**Escopo**: feature flags (gerenciamento unificado), acessibilidade,
cobertura CI, resolução dos bloqueadores técnicos.
**Responsáveis**: Agente 27/Vic (feature flags/entitlements) + 34/Ari
(a11y) + 94/Tess (CI) + 99/Vito (AppSec) + coordenação.
**Ownership**: `src/config/feature-flags.ts`, `src/lib/flags*` (novo),
`.github/workflows/`, scripts de verificação.
**Dependências**: Etapa 03 (flags reconciliadas); correções a11y
`c05b219bee`.
**Prioridade**: P1 (paralelizável com Etapa 04 após tokens).
**Riscos**: flags de UI confundidas com controles de segurança;
localStorage frágil (já mitigado na onda-8).
**Entregáveis**: gerenciamento centralizado de flags (ambiente, tenant,
usuário, percentual, grupos, rollout, auditoria, fallback, rollback);
gate `verify:design-tokens` no CI; investigação `classList null`;
bloqueadores de auth resolvidos; fixtures de teste; cobertura V1/V2.
**Testes**: feature-flag test harness, axe-core CI, typecheck/build.
**Critérios de aceite**: flags com wiring real ou descontinuadas;
SSR/Web Storage fallback comprovado; `classList null` reproduzido e
corrigido ou escalado com evidência.
**DoD**: gate CI verde + matriz de flags publicada + parecer Silas.
**Rollback**: flags desligáveis; workflows aditivos não quebram CI.

## ETAPA 06 — EXPERIÊNCIA OPERACIONAL
**Escopo**: aplicação progressiva nos módulos, componentes e jornadas
do app autenticado (Hub Central, Workspaces, CRM, Pipeline, Inteligência
comercial, Automações, Agentes IA, Comunicação, Voz, WhatsApp, Admin,
Configurações, Relatórios, Busca global, Assistentes, Sidebar,
ModuleRail, Topbar, menus, breadcrumbs, cards, KPI cards, gráficos,
tabelas, kanban, formulários, inputs, botões, badges, filtros,
dropdowns, modais, drawers, bottom sheets, tooltips, popovers,
notificações, toasts, skeletons, estados vazios/erro/sucesso/stale,
mobile).
**Responsáveis**: coordenação + Squads 30 (shell/UX), 40 (CRM),
60 (voz/whatsapp), 70 (IA), 80 (mobile) — cada módulo via handoff ao
owner da MATRIZ_PROPRIEDADE.
**Ownership**: por módulo — NUNCA editar fora da propriedade.
**Dependências**: Etapa 04 APROVADA (gate) + Etapa 05 (flags).
**Prioridade**: P1.
**Riscos**: regressão funcional disfarçada de visual; atrito em
jornadas críticas; performance de backdrop-filter no Android.
**Entregáveis**: rollout progressivo por flag; matriz de telas
aplicada; budgets de performance (backdrop-filter, FPS Capacitor).
**Testes**: E2E jornadas autenticadas, regressão visual, performance.
**Critérios de aceite**: por módulo — DoD local + evidências E1–E11
aplicáveis + zero regressão funcional.
**DoD**: homologação por módulo + parecer Silas por onda.
**Rollback**: flag off por módulo/tenant; V1 preservada.

## ETAPA 07 — EXPERIÊNCIA COMERCIAL
**Escopo**: Landing Page, apresentação institucional, autenticação,
onboarding — mediante **checkpoints específicos de aprovação visual**.
**Responsáveis**: Agente 36/Léo (landing, propriedade
`src/features/landing/**`) + 37/Suri (onboarding) + 96/Nera (auth) +
coordenação.
**Ownership**: `src/features/landing/**`, rotas de auth/login,
onboarding.
**Dependências**: Etapas 02–05; identidade unificada homologada no app.
**Prioridade**: P2.
**Riscos**: quebrar conversão; auth é superfície crítica de segurança.
**Entregáveis**: landing comercial cinematográfica (motion nível
Comercial), login/auth com checkpoint, onboarding unificado.
**Testes**: jornadas públicas, auth flows, SEO, Lighthouse.
**Critérios de aceite**: checkpoint visual aprovado ANTES de merge;
zero alteração de contrato auth/RBAC; regressão de conversão monitorada.
**DoD**: sign-off humano por superfície + parecer Silas.
**Rollback**: landing v2 preservada em `D:\PRESERVACAO\V2-OUTRA-FRENTE\`.

## ETAPA 08 — MOBILE E RESPONSIVIDADE
**Escopo**: adaptação, performance e homologação multiplataforma
(desktop, tablet, mobile, Android/Capacitor).
**Responsáveis**: Squad 80 (Navi coord.; 86 Alana mobile UI; 89 Zico
performance) + coordenação.
**Ownership**: `capacitor.config.ts`, `android/**`, `ios/**`,
componentes mobile.
**Dependências**: Etapa 06 (base visual estável).
**Prioridade**: P2.
**Riscos**: backdrop-filter pesado no Android; safe-area; gestos.
**Entregáveis**: matrizes de viewport, budgets de FPS/memória,
fallback `data-perf="low"` comprovado em device.
**Testes**: device/emulação + `chrome://inspect`, E2E mobile,
regressão visual mobile.
**Critérios de aceite**: zero overflow, safe-area ok, FPS estável,
blur não trava em device de referência.
**DoD**: homologação mobile documentada + parecer Silas.
**Rollback**: flag off; build anterior preservado.

## ETAPA 09 — DOCUMENTAÇÃO E PADRONIZAÇÃO
**Escopo**: consolidar e ampliar os 20 documentos oficiais (lista da
missão §16): identidade institucional, marca, visual, produto,
brandbook, manual de aplicação, design language, design system,
biblioteca de componentes, manual de componentes, manual Icon3D,
motion system, manual de animações, manual de tipografia, manual de
cores/transparências, manual de superfícies/profundidade, manual de
acessibilidade, diretrizes UX/UI, manual de responsividade, diretrizes
para novas interfaces.
**Responsáveis**: Agente 39/Tina (marca/docs) + 33/Célia (DS) +
coordenação.
**Ownership**: `documentacao-aplicacao/**`, `docs/design/**`,
`public/design-lab/**` (atualizar após homologação).
**Dependências**: implementação homologada (Etapas 04–08).
**Prioridade**: P2.
**Riscos**: documentar proposta como se fosse homologada.
**Entregáveis**: documentação refletindo o HOMOLOGADO, distinguindo
propostas/rascunhos/decisões; exemplos corretos/incorretos; specs
técnicas; critérios de aceite.
**Critérios de aceite**: cada manual revisado por dono do domínio +
exemplos validados contra implementação real.
**DoD**: documentação publicada + índice único.
**Rollback**: n/a (docs).

## ETAPA 10 — HOMOLOGAÇÃO DEFINITIVA
**Escopo**: testes, regressão visual, auditoria independente e
preparação da integração.
**Responsáveis**: Agente 09/Silas (auditoria) + Squad 00 (QA) +
Squad Git (integração) + coordenação.
**Ownership**: `.agents/reviews/`, evidências.
**Dependências**: todas as anteriores.
**Prioridade**: P0 (gate final).
**Riscos**: homologar sem evidência; "auditoria sem correção" proibida.
**Entregáveis**: matriz de evidências completa (ver doc 05 §4),
screenshots reais, comparações antes/depois, logs, SHAs auditados,
parecer APROVADO.
**Critérios de aceite**: todos os itens da matriz E1–E11+ cobertos com
artefatos; zero blocker aberto; parecer independente emitido.
**DoD**: APROVADO do Silas + GO humano para integração.
**Rollback**: candidato rejeitado retorna à coordenação p/ saneamento.

---

## Paralelismo permitido

- Etapas 02→03→04 são **sequenciais** (dependência de tokens→DS→piloto).
- Etapa 05 pode paralelizar com 04 após Etapa 03 (arquivos disjuntos:
  flags/CI vs features/home).
- Etapas 06–08 são sequenciais por superfície.
- Documentação (09) pode iniciar como rascunho após 04, finaliza após 08.
- Auditoria (10) é contínua por onda, consolidada no fim.

## Ondas/lotes anteriores → mapeamento

| Origem | Destino |
|---|---|
| Aurora v3.2 O0–O6 | Etapas 02 (O2), 03 (O3/O4 parcial), 04–05 (O5), 09 (O6) |
| V2 ondas 1/3/4/transversais | Etapa 03 (reconciliação) + 06 (aplicação) |
| Design System Lotes 01–03 | Etapa 02 (tokens/gate) + 03 (componentes) + 09 (docs) |
| Correções a11y `c05b219bee` | Etapa 05 (preservar e integrar) |
| Flags `integracao/onda-8` | Etapa 05 (base do gerenciamento) |
