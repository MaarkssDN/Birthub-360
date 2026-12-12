⚠️ DEGRADED: single-context (avaliação por leitura de código, diff `fa49da59..HEAD` e goldens antigos; sem renderização ao vivo, sem overlay do detector e sem Assessment A/B isolados entre si: o mesmo subagente leu o código e os JSON do detector)

# Impeccable · Onda 06 — critique final (reavaliação independente)

Data: 2026-12-12 · Branch: `claude/project-thread-7kxryi` · Comparação: `fa49da59` (antes) → `ae742309` (depois).
Avaliador: subagente independente, não autor das Ondas 02–05. Escopo: app autenticado `/app/*`, modo Operate.
Landing e Login fora por decisão humana.

Evidência visual: só os goldens de `visual-regression/baselines/visual.spec.ts/`, **todos de antes** das mudanças.
**Não existem screenshots de depois.** Toda nota de depois vem do código; nada foi visto renderizado. Detector:
`/tmp/detect-src.json` (49) → `/tmp/detect-final.json` (46), lidos depois da revisão do código.

## Nota de design (Nielsen), antes → depois

| # | Heurística | Antes | Depois | Problema principal depois |
|---|---|---|---|---|
| 1 | Visibilidade do status | 2 | **3** | Status fixos do dashboard e do CRM saíram e o sino deixou de fingir "zero"; resta o status fixo "Operacional / Livre de Erros" em `voice-hub/pages/Dashboard/Observability.tsx:201-203`, e a falha do sino só aparece para leitor de tela ou hover (`layout/AppTopbar.tsx:240-246`) |
| 2 | Linguagem do usuário | 2 | **2** | "SSE Live", "Polling Ativo" e "Processando algoritmos cognitivos" foram trocados; seguem "Zero Alucinação com Guardrails" (`intelligence/components/IntelligenceHub.tsx:346`), "Revenue OS" no rodapé da navegação (`layout/ModuleNavPanel.tsx:340`) e "Áudio & Transcrição Live" (`copilot/components/LiveCopilotHUD.tsx:613`) |
| 3 | Controle e liberdade | 3 | **3** | Sem mudança; sair continua a um clique, sem confirmação (`layout/AppTopbar.tsx:278`) |
| 4 | Consistência | 2 | **2** | Botão `brand` ainda em verde-limão (`ui/Button.tsx:31`, decisão pendente); 11 cores de módulo (`layout/moduleThemes.ts:67-519`) contra 3 da marca; o vazio do kanban ficou bom, mas os outros estados vazios não foram revistos |
| 5 | Prevenção de erro | 2 | **2** | O avatar parou de parecer clicável (sem `cursor-pointer`/`whileHover`), mas o botão de sair continua colado nele, sem confirmação |
| 6 | Reconhecer em vez de lembrar | 2 | **2** | Rótulos do painel em 2 linhas (`ModuleNavPanel.tsx:311`) e título mobile com mais espaço (`AppTopbar.tsx:137`); o rail continua só com ícone e o nome depende de `title` (`layout/ModuleRail.tsx:139-144`) |
| 7 | Flexibilidade e eficiência | 3 | **3** | Sem mudança: ⌘K, views salvas, seleção em lote, presets por papel |
| 8 | Estética minimalista | 1 | **2** | Conteúdo principal do dashboard e do CRM ficou mais limpo (5 pílulas/eyebrows decorativos fora, rótulos de KPI sem caixa alta, dica sem gradiente); a periferia segue ruidosa: mascote + 3–4 botões flutuantes, 6 pílulas que repetem o nome do KPI (`SinglePageDashboard.tsx:206-367`), glow e blur em quase todo card |
| 9 | Recuperação de erro | 2 | **2** | Falha das notificações agora é anunciada; "Meu Espaço" sem ação e primeira tela com 8 KPIs zerados sem próximo passo continuam |
| 10 | Ajuda | 2 | **2** | A dica do CRM não depende mais de hover (`components/CrmBoard.tsx:697-698`); as outras dicas não foram revistas |
| **Total** | | **21/40** | **23/40** | **Aceitável** |

Só duas notas subiram, e só onde o diff mostra a causa removida: (1) os status sem dado que derrubavam a
heurística 1 e (8) o ruído no conteúdo principal das duas telas mais usadas. As outras melhorias são reais, mas
pontuais demais para mudar a faixa da heurística.

## Veredito de especificidade

**Mais autoral do que na Onda 01 nas telas tocadas; o resto do app continua igual.** Dashboard e CRM perderam a
camada de "SaaS neon genérico" que mais pesava (pílulas de status inventado, eyebrow de marketing, ponto pulsando
sem estado, caixa alta em todo rótulo). O que é deste produto continua de pé: rail de módulos + painel contextual,
sync com Bitrix24 nas ações do funil, presets SDR/Closer/Gestor, dica do funil que fala em estagnação e tecnologia.

O que segue genérico: a paleta neon de 3 cores diluída em 11 cores de módulo, verde-limão como CTA, pill badge em
todo card de KPI, glow/blur por padrão, frases de marketing dentro do produto ("Zero Alucinação com Guardrails") e
emoji como ícone na gaveta do lead. As ondas tocaram 18 arquivos de ~600; a maior parte das telas não foi revista.

**Detector:** 3 achados resolvidos (bounce no HUD do copiloto); 14 continuam no escopo (gradientes violeta em
`characters/*`, side-tab no Voice Hub, bounce em `globals.css:599` e `aurora-glass.css:780`, grade em
`globals.css:1631`). `gradient-text` em `official-identity.css:398,403` é falso positivo para a regra da casa.
O detector não enxerga status fabricado, emoji nem hex em JSX; isso veio da leitura.

**Overlay visual:** não disponível (sem navegador).

## Impressão geral

As ondas fizeram o certo primeiro: tiraram o que mentia para o vendedor. O app ficou mais confiável nas duas telas
centrais. A maior oportunidade agora é sistêmica: a cor (módulos, paleta crua, limão) e as camadas flutuantes no
celular. Enquanto isso não andar, a sensação geral continua "Aceitável".

## O que funciona

- **Diagnóstico honesto no CRM e no dashboard.** O que aparece como estado agora vem de dado (`pipelineMetrics`,
  conexão ao vivo) e há teste garantindo que "Pipeline Saudável" não volta (`tests/unit/components/CrmBoardToolbar.test.tsx:110-111`).
- **Espera da Inteligência bem resolvida.** Uma barra indeterminada, texto simples ("Isso costuma levar alguns
  segundos.") e `role="status"` (`components/Intelligence.tsx:815`), no lugar de quatro animações.
- **Navegação em 3 níveis** com estado ativo claro, agora sem rótulos cortados no painel e sem a busca quebrando em
  4 linhas (`AppTopbar.tsx:164`; o defeito aparecia em todo golden desktop/laptop de antes).

## Problemas prioritários

1. **[P1] Camadas flutuantes no celular**
   - **Por que importa:** o closer no celular perde o terço de baixo da tela; o golden `crm-light-mobile-linux.png`
     (antes) mostra mascote + 3 botões sobre a dica do funil. O `pb-24` (`MainLayout.tsx:148`) só garante o fim da página.
   - **Correção:** um único ponto de entrada no celular; `AssistantsDock.tsx:101` e `CopilotTrigger.tsx:37` ocupam a
     mesma posição; `ModuleAgentWidget.tsx:288` fica sobre o fim da sidebar.
   - **Comando:** `/impeccable adapt`, `/impeccable distill`.
2. **[P1] Status fixo no Observability do Voice Hub**
   - **Por que importa:** é o mesmo defeito que as ondas tiraram do dashboard: afirma "Operacional / Livre de Erros" sem medir.
   - **Correção:** ligar ao health check real (já existe `checks?.database`/`checks?.redis` em `overviewSections.tsx:551,560`) ou remover.
   - **Comando:** `/impeccable harden`.
3. **[P2] Cor do sistema diluída**
   - **Por que importa:** com 11 cores de módulo, limão no CTA e 5.214 classes de paleta crua, nada sinaliza "ação" de forma única.
   - **Correção:** reduzir `moduleThemes.ts` à paleta do Design Language; decidir o limão; migrar paleta crua por módulo.
   - **Comando:** `/impeccable colorize`.
4. **[P2] Ruído na periferia**
   - **Por que importa:** pílula repetindo o nome do KPI, glow em todo card e loops sem estado (ping "Online" em todas as
     telas, `layout/SyncIndicator.tsx:228`) competem com o dado.
   - **Correção:** tirar as pílulas que repetem o rótulo; `motion-safe:` ou remoção nos loops restantes.
   - **Comando:** `/impeccable quieter`, `/impeccable animate`.
5. **[P2] Primeira tela vazia sem próximo passo**
   - **Por que importa:** conta nova vê 8 cartões "0 / R$ 0 / 0.0%" sem orientação; não foi tocado.
   - **Comando:** `/impeccable onboard`.

## Sinais por persona

- **SDR experiente:** som de navegação continua ligado por padrão (`lib/soundEffects.ts:18,23`); módulos ainda aparecem
  no rail e na lista. Ganhou: colunas vazias do kanban explicam o que fazer, sem emoji.
- **Gestor novo:** zeros sem orientação e "Meu Espaço" sem saída continuam; a troca de papel ganhou contraste
  (`text-on-brand`, `SinglePageDashboard.tsx:907`), mas não ganhou explicação.
- **Closer no celular:** título com mais espaço e filtros do CRM sem vazar (`CrmBoardToolbar.tsx:308,329,348`), mas
  as camadas flutuantes ainda cobrem conteúdo. Nada disso foi visto renderizado.

## Observações menores

- Emojis da gaveta do lead (`crm/components/LeadDetailDrawerHeader.tsx:91`, `LeadDetailDrawerBantSection.tsx:11,21,34,124`,
  `LeadDetailDrawerBitrixSection.tsx:18`) ficaram para uma rodada com conjunto de ícones decidido.
- `ProductivityHeatmapWidget.tsx:136-137` ainda mistura hex (`#121316`) e `emerald-800` sobre tinta azul.
- O comentário "Ronas IT Cardiology / Spatial UI" segue em `CrmBoardToolbar.tsx:211`: inofensivo, mas é referência de estilo, não do produto.

## Perguntas para considerar

- O que o vendedor perde se o mascote e os botões flutuantes virarem um único botão?
- Se a marca tem 3 cores, por que cada módulo precisa de uma própria?
- O que deveria aparecer no lugar dos 8 zeros na primeira entrada de uma conta nova?

## Decisões que continuam com o Marcelo (não são defeito)

- Liberar ou não **landing e login** (proibidos pelo `PRODUCT.md`/`DESIGN.md`).
- Manter ou retirar o **Laboratório da Home** — `features/home/CentralModulesHome.tsx:184-262` (Alternativas A–D, em produção).
- Manter o **verde-limão** `--neon-lime #d4f434` (`styles/globals.css:230`) como cor dos botões `brand`/`lime`/`electric`
  (`ui/Button.tsx:24-31`) ou voltar ao azul de marca. Já registrado como pendente no `DESIGN.md`.

## Limites desta avaliação

Sem renderização, sem screenshots de depois, sem contraste medido, sem toque testado. `test:e2e`, `test:visual` e
`test:integration` não rodaram em nenhuma onda. Reexecutei apenas os 2 testes unitários tocados (14 passando);
os demais resultados de gate são os declarados nos registros das Ondas 02–05.

Questions skipped: reavaliação final por subagente sem canal com o usuário; as decisões humanas acima seguem para o Marcelo pelo coordenador.
