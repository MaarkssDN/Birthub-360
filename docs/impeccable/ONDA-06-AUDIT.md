# Impeccable · Onda 06 — audit final (reavaliação independente)

Data: 2026-12-12 · Branch: `claude/project-thread-7kxryi` · Base de comparação: `fa49da59` → `HEAD` (`ae742309`).
Avaliador: subagente independente (não é autor das Ondas 02–05). Escopo igual ao da Onda 01: app autenticado
`/app/*`, modo Operate. Landing (`src/features/landing/**`) e Login ficam fora por decisão humana.

**Método e limites.** Leitura do diff real (`git diff fa49da59..HEAD -- src tests DESIGN.md`: 18 arquivos,
+177/−110 linhas, de ~600 `.tsx` do app), contagens com `git grep` em `fa49da59` e em `HEAD`, e comparação de
`/tmp/detect-src.json` (antes) com `/tmp/detect-final.json` (depois). **Sem navegador** (download do Chromium
bloqueado no ambiente): nenhuma tela renderizada, nenhum contraste medido em pixel, nenhum gesto de toque testado.
**Não existem screenshots de depois**: os goldens de `visual-regression/baselines/visual.spec.ts/` são todos de
antes das mudanças e não foram recapturados. Reexecutei só os 2 testes unitários tocados pelas ondas
(`AppTopbar.notifications.test.tsx`, `CrmBoardToolbar.test.tsx` → 14 testes passando); typecheck, lint e o resto
das suítes são os números declarados nos registros das ondas, **não reexecutados** por mim.

## Nota de saúde (antes → depois)

| # | Dimensão | Antes | Depois | Movimento | Achado que sustenta a nota de depois |
|---|---|---|---|---|---|
| 1 | Acessibilidade | 2 | **2** | ↑ dentro da faixa | Branco sobre marca saiu do núcleo do app (dashboard), mas restam 23 ocorrências em `voice-hub/**` (ex.: `voice-hub/pages/Dashboard/Developers.tsx:107`, `Playground.tsx:289`) e o contraste da paleta crua em 207 arquivos segue sem medição |
| 2 | Performance | 2 | **2** | ↑ mínimo | Loops contínuos caíram de 390 para 380 e `repeat: Infinity` de 41 para 39; seguem, por exemplo, o ping verde em todas as telas (`layout/SyncIndicator.tsx:228`) e o pulso do mascote (`ui/ModuleAgentWidget.tsx:436`) |
| 3 | Theming | 2 | **2** | = | Paleta crua 5.217 → 5.214 classes; hex em `.tsx` 957 → 957; 11 cores de módulo em `layout/moduleThemes.ts:67-519`; `--neon-lime` em `styles/globals.css:230` ainda é a cor do botão `brand` (`ui/Button.tsx:31`) |
| 4 | Responsivo | 2 | **2** | ↑ dentro da faixa | Busca da topbar, título mobile e filtros do CRM corrigidos no código, mas a pilha de camadas fixas continua: `ui/ModuleAgentWidget.tsx:288` (esquerda), `layout/AssistantsDock.tsx:101` e `ui/CopilotTrigger.tsx:37` no mesmo canto (`bottom-4 right-4`), `ui/VoiceCommandWidget.tsx:154`, `ui/BugReportButton.tsx:77` |
| 5 | Integridade | 2 | **2** | ↑ dentro da faixa | Os 3 status fabricados citados na Onda 01 saíram; resta um do mesmo tipo em `voice-hub/pages/Dashboard/Observability.tsx:201-203` ("Status do Sistema: Operacional / Livre de Erros", valor fixo) e a deriva de paleta/emoji continua |
| **Total** | | **10/20** | **10/20** | | **Aceitável (trabalho significativo)** |

Por que nenhuma nota subiu de faixa: as ondas corrigiram, com evidência no diff, a maior parte dos achados
**pontuais** da Onda 01 (status fabricados, busca quebrada, select vazando, contraste no dashboard, bounce). As
notas da Onda 01, porém, eram sustentadas também por problemas **sistêmicos** (paleta crua, hex, cores de módulo,
animação contínua, camadas flutuantes) que quase não se moveram. Pela régua do `audit.md`, cada dimensão ainda
tem "lacunas significativas" (2), não "lacunas menores" (3). A coluna "Movimento" registra o progresso real sem
inflar a nota.

## Veredito de integridade

**Reprovado em parte, melhor que na Onda 01.** O que quebrava a confiança no produto (diagnóstico "Pipeline
Saudável" fixo, "SISTEMA OPERACIONAL" sem estado, selo "Ativo" com valor `—`, sino que mostrava "zero" quando a
consulta falhava) foi corrigido e tem teste (`tests/unit/components/CrmBoardToolbar.test.tsx:110-111`,
`tests/unit/components/layout/AppTopbar.notifications.test.tsx`). A deriva de sistema descrita na Onda 01 continua
de pé: 11 cores de módulo contra uma paleta de 3, verde-limão fora do DESIGN.md como CTA, emoji como ícone na gaveta
de lead e um status fixo do mesmo tipo no Observability do Voice Hub, que a Onda 01 não tinha listado.

## Detector (determinístico)

- Antes: 49 achados (17 no escopo). Depois: 46 achados (14 no escopo). Os 32 restantes estão em `src/features/landing/**`.
- **Resolvidos (3):** `bounce-easing` em `copilot/components/LiveCopilotHUD.tsx:618,622,626` (agora `motion-safe:animate-pulse`).
- **Continuam (14 no escopo):**
  - `ai-color-palette`: `characters/characterCatalogAgents.ts:184,370,619`, `characters/characterCatalogPillars.ts:163,194`.
  - `bounce-easing`: `styles/globals.css:599`, `styles/aurora-glass.css:780`.
  - `side-tab` (border-l-4): `voice-hub/pages/Dashboard/Results.tsx:190`, `voice-hub/pages/Results.tsx:374`.
  - `codex-grid-background`: `styles/globals.css:1631`.
  - `gradient-text`: `styles/official-identity.css:398,403` (falso positivo quanto à regra da casa: gradiente de
    título previsto no Design Language v2.0 §2) e `voice-hub/components/landing/HeroSection.tsx:35`, `MetricsBar.tsx:23`
    (landing do Voice Hub, dono 65 Lena).
- O detector não pega status fabricados, emoji, hex em JSX nem `text-white` sobre marca: as contagens abaixo vieram de `git grep`.

## Contagens sistêmicas (fora de `landing/**`)

| Sinal | `fa49da59` | `HEAD` |
|---|---|---|
| `bg-brand` + `text-white` na mesma linha `.tsx` | 31 | 23 (todas em `voice-hub/**`) |
| Classes de paleta crua do Tailwind (`amber-500`, `emerald-800`…) em `.ts/.tsx` | 5.217 | 5.214 |
| Arquivos `.tsx` com paleta crua | 207 | 207 |
| Hex literal em `.tsx` | 957 | 957 |
| `animate-pulse/spin/ping/bounce` em `.tsx` | 390 | 380 (6 com `motion-safe:`) |
| `repeat: Infinity` (Framer Motion) | 41 | 39 |
| Emoji em `.ts/.tsx` | — | 338 em 99 arquivos (inclui textos de agente/backend; ver gaveta de lead abaixo) |

Nota: a Onda 01 falava em 37 ocorrências de branco sobre marca; minha contagem por linha em `fa49da59` dá 31
(diferença de método de busca, não de código). O sentido não muda: o núcleo do app foi limpo, o Voice Hub não.

## O que melhorou (com evidência no diff)

- **Status fabricados removidos** — `CrmBoardToolbar.tsx` (chip "Diagnóstico: Pipeline Saudável" e eyebrow
  "PIPELINE COMERCIAL REVENUE OS", ambos com ponto pulsando); `SinglePageDashboard.tsx` (pílulas "Command Center
  360°" com radar girando e "SISTEMA OPERACIONAL", selo "Ativo" do card de pipeline). Teste atualizado.
- **Falha visível no sino** — `layout/AppTopbar.tsx:53,240-246`: a falha da consulta muda o nome acessível e o
  `title`; teste novo cobre sucesso e falha.
- **Contraste** — `bg-brand text-white` → `text-on-brand` em `SinglePageDashboard.tsx:907`,
  `UnifiedTimelineWidget.tsx:306,346`, `ProductivityHeatmapWidget.tsx:135,170,179`, `DashboardBuilderModal.tsx:224,268`;
  selo da dica em `amber-800` no claro (`ui/ContextualTip.tsx:35,40,59,85`).
- **Espera anunciada** — `Intelligence.tsx:815` com `role="status"` + `aria-live="polite"`; quatro animações
  contínuas trocadas pela barra indeterminada que já existia.
- **Responsivo** — busca da topbar com `min-w-0` + `truncate` (`AppTopbar.tsx:164`); ícone do módulo some no
  celular para dar lugar ao título (`AppTopbar.tsx:137`); filtros do CRM com `min-w-0 flex-1` e teto de 16rem a
  partir de `sm` (`CrmBoardToolbar.tsx:308,329,348`); `pb-24` no `<main>` e na navegação do módulo
  (`MainLayout.tsx:148`, `ModuleNavPanel.tsx:183`); rótulo do módulo em 2 linhas (`ModuleNavPanel.tsx:311`).
- **Movimento** — bounce fora do HUD do copiloto; logo do React parou de girar em todo card (`ui/TechToolLogo.tsx:361`);
  ponto de não lidas sem pulso; `motion-safe:` no ponto "ao vivo" (`RealtimeCockpitWidget.tsx:96`).
- **Avatar** — sem `cursor-pointer` nem `whileHover` (não promete ação que não existe).
- **Kanban** — sem emoji no cabeçalho e no vazio; estado vazio explica (`crm/components/KanbanColumn.tsx:131-136`).
- **Documentação** — `DESIGN.md` com canvas claro real (`#F0EFE9`) e pendência do `--neon-lime` registrada.

## O que continua aberto (defeitos)

- **[P1] Status fixo no Voice Hub** — `voice-hub/pages/Dashboard/Observability.tsx:201-203`: "Operacional" e "Livre
  de Erros" escritos à mão, mesmo padrão que as ondas removeram do dashboard. Dono: Squad 60. → `harden`, `clarify`.
- **[P1] Camadas flutuantes** — `ui/ModuleAgentWidget.tsx:288` (`fixed bottom-4 left-4 z-50`) segue sobre o fim da
  sidebar; `layout/AssistantsDock.tsx:101` e `ui/CopilotTrigger.tsx:37` usam a mesma posição `bottom-4 right-4 z-[900]`;
  `ui/VoiceCommandWidget.tsx:154` e `ui/BugReportButton.tsx:77` ao lado. O `pb-24` deixa alcançar o fim da página,
  mas no meio da rolagem o conteúdo continua coberto no celular (golden `crm-light-mobile-linux.png`, de antes, mostra
  mascote + 3 botões sobre a dica). → `adapt`, `distill`.
- **[P1] Branco sobre marca no Voice Hub** — 23 linhas, ex.: `voice-hub/pages/Dashboard/AgentOS.tsx:445,472`,
  `Developers.tsx:107,251,464,560`, `Playground.tsx:289,389,430`. A cor vem do tenant; com cor clara reprova AA.
  Deixado de propósito na Onda 02 (já existe `getAccessibleTextOnBrand` em `voice-hub/components/CommandPalette.tsx:57`,
  que essas telas não usam). Dono: Squad 60. → `colorize`.
- **[P2] Paleta crua e hex** — sem movimento (5.214 classes, 957 hex). Exemplo no próprio arquivo tocado:
  `ProductivityHeatmapWidget.tsx:136-137` (`text-[#121316]`, `text-emerald-800` sobre tinta azul). → `colorize`.
- **[P2] 11 cores de módulo** — `layout/moduleThemes.ts:67,112,153,199,244,290,336,382,428,474,519`
  (`#00D4FF`, `#FF2D9B`, `#8B7DFF`, `#FFC107`, `#10B981`, `#A855F7`, `#FF6B35`, `#FF3366`, `#94A3B8`, `#06B6D4`,
  `#D946EF`) e 171 hex só nesse arquivo; o Design Language tem 3 cores de marca. → `colorize`.
- **[P2] Animação contínua sem estado** — `layout/SyncIndicator.tsx:228` (ping verde enquanto "Online", em todas as
  telas, sem `motion-safe:`); `ui/ModuleAgentWidget.tsx:436`; `crm/components/LeadActionBar.tsx:74`;
  `dashboard/components/ProductivityHeatmapWidget.tsx:226`; `RealtimeCockpitWidget.tsx:80`. Param com
  `prefers-reduced-motion` pelo bloco global de `globals.css`, mas para os demais seguem como loop decorativo. → `animate`.
- **[P2] Emoji como ícone na gaveta do lead** — `crm/components/LeadDetailDrawerHeader.tsx:91`,
  `LeadDetailDrawerBantSection.tsx:11,21,34,124`, `LeadDetailDrawerBitrixSection.tsx:18`,
  `leadDetailDrawer.constants.ts:3-4`. Adiado de propósito na Onda 05 (pede um conjunto de ícones decidido). → `polish`.
- **[P2] Falha do sino só é perceptível por leitor de tela ou hover** — `AppTopbar.tsx:240-246` muda `aria-label` e
  `title`, mas quem enxerga e usa toque não vê diferença entre "zero" e "falhou". → `harden`.
- **[P2] Rail só com ícone** — `layout/ModuleRail.tsx:139-144`: `aria-label` resolve leitor de tela; para quem enxerga
  o nome depende de `title` (hover). Não mexido.
- **[P3] Gradientes violeta e side-tab** — ver Detector.

## Decisões humanas pendentes (não são defeito de execução)

- **Landing e Login** — proibidos pelo `PRODUCT.md`/`DESIGN.md`; fora deste audit.
- **Laboratório da Home** — `features/home/CentralModulesHome.tsx:184-262` ("Laboratório Visual — Escolha a Proposta
  de Home", Alternativas A–D) continua em produção. Manter ou retirar é escolha do Marcelo.
- **Botão verde-limão** — `ui/Button.tsx:24-31` (variantes `electric`, `lime`, `brand`) sobre `--neon-lime #d4f434`
  (`styles/globals.css:230-231`). Agora documentado como pendente no `DESIGN.md`; a decisão continua aberta.

## O que não foi verificado

- Nenhuma tela renderizada depois das mudanças; **não existem screenshots de depois**. Truncamento da busca, título
  mobile, filtros do CRM e efeito do `pb-24` foram avaliados só pelo código.
- Contraste em pixel (claro e escuro), inclusive `text-on-brand` e `amber-800` sobre `amber-500/20`.
- Efeito do `pb-24` em telas de altura total (kanban com rolagem interna): não verificado na época; o `pb-24` do `<main>` foi revertido depois do parecer do 09 por duplicar a folga do kanban.
- Gestos de toque (arrastar no kanban em Android/Capacitor).
- `test:e2e`, `test:visual` e `test:integration`: NÃO EXECUTADOS em nenhuma onda (Chromium bloqueado).
- Typecheck, lint e suítes unitárias amplas: declarados nos registros das Ondas 02–05, não reexecutados nesta reavaliação.

## Ações recomendadas

1. **[P1] `/impeccable harden`** — trocar o status fixo de `Observability.tsx:201-203` por estado real ou removê-lo; dar sinal visível à falha do sino.
2. **[P1] `/impeccable adapt`** — juntar as camadas flutuantes num ponto só no celular (`ModuleAgentWidget`, `AssistantsDock`, `CopilotTrigger`, `VoiceCommandWidget`, `BugReportButton`).
3. **[P1] `/impeccable colorize`** — aplicar `getAccessibleTextOnBrand` nas 23 linhas do Voice Hub (via handoff para a Squad 60).
4. **[P2] `/impeccable colorize`** — reduzir `moduleThemes.ts` à paleta do Design Language e atacar paleta crua/hex por módulo.
5. **[P2] `/impeccable animate`** — `motion-safe:` ou remoção nos loops listados, começando por `SyncIndicator.tsx:228` (aparece em todas as telas).
6. **[P2] `/impeccable polish`** — conjunto de ícones para temperatura/BANT e saída dos emojis da gaveta do lead.

## Depois do parecer do 09 (BLOQUEADO)
- `MainLayout.tsx`: `pb-24` do `<main>` revertido. O kanban é `h-full` e já reserva `pb-24` próprio
  (`CrmBoard.tsx:710`); com os dois, a tela do CRM ganhava ~96px de rolagem vazia. A folga contra os
  botões flutuantes continua só no painel de módulos (`ModuleNavPanel.tsx`).
- `AppTopbar.tsx`: avatar virou `<div>` comum (o `motion.div` ficou sem animação na Onda 04).
- Handoffs abertos: `.agents/handoffs/impeccable-para-31-33-40-redesign-ciencia.md` e
  `.agents/handoffs/impeccable-para-05-94-e2e-visual-redesign.md`.
