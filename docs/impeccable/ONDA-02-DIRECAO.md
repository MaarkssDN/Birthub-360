# Onda 02 — Direção (shape, layout, typeset, colorize, bolder)

Data: 2026-12-12 · Base: `fa49da59` · Modo Impeccable: **Operate** (app autenticado).

## Direção escolhida
O app é ferramenta de trabalho repetido. A direção é contenção: a cor de marca (Azul Neon) marca só
ação primária, seleção e estado; texto de apoio em tons neutros; nada de rótulo em caixa alta para
cada número. Landing e Login ficam fora (PRODUCT.md/DESIGN.md: decisão humana).

## O que mudou
| Área | Arquivo | Mudança | Motivo (achado da Onda 01) |
|---|---|---|---|
| layout | `layout/AppTopbar.tsx` | busca com `min-w-0` + `truncate`; ícone 3D do título só a partir de `sm` (wrapper `hidden sm:contents`, porque `.icon-3d` é CSS sem layer e vence `hidden`) | texto da busca quebrava em 4 linhas; título virava "Comm…" no celular |
| layout | `layout/ModuleNavPanel.tsx` | `pb-24` na navegação; rótulo do módulo com `line-clamp-2` | último item ficava atrás do widget fixo; nomes longos cortados |
| layout | `layout/MainLayout.tsx` | `pb-24` no `<main>` (**revertido depois**, ver ONDA-06-AUDIT) | conteúdo final ficava sob os botões flutuantes |
| colorize | 4 arquivos de `features/dashboard/components/` | `bg-brand text-white` → `bg-brand text-on-brand` | branco sobre azul neon reprova AA (regra da constituição §7.5) |
| colorize | `ui/ContextualTip.tsx` | selo e ação em `amber-800` no claro, `amber-300/400` só no escuro | âmbar claro sobre fundo claro abaixo de 4.5:1 |
| typeset | `dashboard/components/SinglePageDashboard.tsx` | rótulos dos KPIs sem `uppercase tracking-wider`, peso `semibold` | caixa alta em todo rótulo é ruído em tela de uso diário |

`bolder`: nada aplicado. O dashboard já tem contraste de escala; deixar mais "ousado" iria contra o
modo Operate. `shape`: a direção acima é o resultado.

## Não mexido de propósito
- Botões do voice-hub (`--brand-color` vem do tenant).
- Variantes `brand`/`lime`/`electric` do `Button` (`--neon-lime` fora do DESIGN.md): decisão do Marcelo.
- "Laboratório Visual" da home: decisão do Marcelo.

## Verificação
- `npx tsc --noEmit` → exit 0.
- `npx biome lint` nos caminhos tocados → 0 erros, 14 avisos (mesmos 14 na base).
- `vitest` (layout, dashboard, ui) → 23 arquivos, 226 testes passando.
- Visual no navegador: **NÃO EXECUTADO** (download do Chromium bloqueado no ambiente).
