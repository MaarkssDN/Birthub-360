# Impeccable · Onda 01 — critique (estado inicial)

⚠️ DEGRADED: Assessment A rodou como subagente isolado; Assessment B (detector) rodou no contexto
principal e antes da síntese de A; sem navegador na nuvem, então sem overlay ao vivo. Evidência visual:
goldens de `visual-regression/baselines/visual.spec.ts/` (máscaras magenta = conteúdo dinâmico).

## Nota de design (Nielsen)
| # | Heurística | Nota | Problema principal |
|---|---|---|---|
| 1 | Visibilidade do status | 2 | "Pipeline Saudável" e "SISTEMA OPERACIONAL" fixos, sem dado |
| 2 | Linguagem do usuário | 2 | Jargão técnico na UI ("Polling Ativo", "SSE Live", "JobRole", nomes de env var) |
| 3 | Controle e liberdade | 3 | Voltar seguro e dicas dispensáveis; logout de um clique ao lado do avatar |
| 4 | Consistência | 2 | Botão `brand` em verde-limão fora do DESIGN.md; estados vazios inconsistentes |
| 5 | Prevenção de erro | 2 | Avatar é `div` clicável sem ação, colado no logout |
| 6 | Reconhecer em vez de lembrar | 2 | Rail só com ícones; rótulos truncados; título mobile "Comm…" |
| 7 | Flexibilidade e eficiência | 3 | ⌘K, views salvas, seleção em lote, presets por papel |
| 8 | Estética minimalista | 1 | 8 KPIs zerados, 3 FABs + mascote, ~10 pills por tela, tile em todo ícone |
| 9 | Recuperação de erro | 2 | Falha de notificações vira zero silencioso; estado vazio do Workspace sem ação |
| 10 | Ajuda | 2 | Dicas existem, mas dependem de hover em app Android |
| **Total** | | **21/40** | **Aceitável** |

## Veredito de especificidade
Metade autoral, metade "SaaS neon genérico". Autoral: rail de módulos + painel contextual, ações de sync
com Bitrix24, presets SDR/Closer/Gestor, personas de agente por módulo. Genérico: pill badge em todo card,
bordas com glow, linhas decorativas de "fluxo de dados", frases de marketing dentro do produto
("Zero Alucinação com Guardrails"), e a paleta neon de 3 cores diluída em 11 cores de módulo.

## Problemas prioritários
1. **Status fabricados** (P0): ver audit. Quebra a confiança no diagnóstico do produto.
2. **Laboratório de propostas de Home em produção** — `src/features/home/CentralModulesHome.tsx:184-262`
   ("Laboratório Visual — Escolha a Proposta de Home", Alternativas A–D). **Decisão humana**: pode ter sido
   pedido de propósito para você escolher; não removo sem o seu sim.
3. **Busca da topbar quebrada** (P1) e **camadas flutuantes cobrindo conteúdo** (P1): ver audit.
4. **Contraste e tokens** (P1): branco sobre `bg-brand`, badge âmbar ilegível, 6 cores de módulo fora da paleta.
5. **Primeira tela vazia sem próximo passo** (P2): conta nova vê 8 cartões "0 / R$ 0 / 0.0%".

## Sinais por persona
- **SDR experiente**: módulos listados duas vezes (rail + lista), colunas vazias só com "Solte cards aqui"
  e emoji, som de navegação ligado por padrão.
- **Gestor novo**: zeros sem orientação, "Meu Espaço" sem saída, troca de papel sem explicação.
- **Closer no celular**: título truncado, ações viram ícones sem rótulo, FABs cobrem conteúdo.

## O que funciona
Navegação em 3 níveis com estado ativo visível; atalhos reais de operador; temas claro/escuro completos.

## Decisões que ficam com o Marcelo
- Liberar ou não landing e login (proibidos pelo PRODUCT.md/DESIGN.md).
- Manter ou retirar o Laboratório de propostas da Home.
- Manter o verde-limão `--neon-lime` como cor de CTA (não consta no DESIGN.md) ou voltar ao azul de marca.

Questions skipped: as perguntas acima seguem no relatório da onda para o Marcelo; o trabalho segue com
os defaults conservadores (não tocar landing/login/laboratório/limão até decisão).
