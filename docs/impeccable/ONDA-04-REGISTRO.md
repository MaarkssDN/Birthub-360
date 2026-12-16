# Onda 04 — harden, optimize, extract

Data: 2026-12-12 · Base: `b2f33a2a`.

| Comando | Arquivo | Mudança | Por quê |
|---|---|---|---|
| harden | `layout/AppTopbar.tsx` | se a consulta de não lidas falha, o sino passa a dizer "não foi possível carregar a contagem" (nome acessível + `title`), em vez de parecer "zero não lidas" | falha silenciosa (AGENTS.md §32: erro relevante fica visível) |
| harden | `layout/AppTopbar.tsx` | avatar sem `cursor-pointer` e sem `whileHover` | parecia clicável e não faz nada; ficava ao lado do botão de sair |
| harden | `Intelligence.tsx` | estado "gerando" com `role="status"` e `aria-live="polite"`; título "Gerando análise"; texto "Isso costuma levar alguns segundos." no lugar de "Processando algoritmos cognitivos..." | leitor de tela não anunciava a espera; texto técnico e vago |
| optimize | `Intelligence.tsx` | saíram os dois anéis girando e os dois pulsos; ficou a barra indeterminada que já existia | quatro animações contínuas dizendo a mesma coisa |
| optimize | `ui/TechToolLogo.tsx` | logo do React parou de girar | girava em todo card do kanban que lista React: custo contínuo sem informação |
| optimize | `layout/AppTopbar.tsx` | ponto de não lidas sem pulso | a presença do ponto já é o aviso; pulso infinito no topo de todas as telas |
| extract | — | nada extraído | os ajustes desta leva são pontuais; criar componente novo violaria P2 (abstração de uso único) |

Animações contínuas restantes (`ParticleSystem`, `HolographicCard`, `OrbitRing`, `PillarIcons`,
ícones animados) já param com `prefers-reduced-motion` via `<MotionConfig reducedMotion="user">`
(App.tsx) e o bloco `@media (prefers-reduced-motion)` de `globals.css`. Não foram mexidas: várias
estão em telas de marca/landing ou exigem decisão visual maior.

Teste novo: `tests/unit/components/layout/AppTopbar.notifications.test.tsx` (sucesso e falha da
contagem). Aprendizado: `beforeEach(() => mock.mockReset())` devolve o mock e o Vitest 4 o executa
como hook de limpeza; usar corpo com chaves.

## Verificação
- `npx tsc --noEmit` → exit 0.
- `npx biome lint` / `format` nos arquivos tocados → sem erro, sem diferença.
- `vitest` tests/unit/components + intelligence → 69 arquivos, 475 testes passando, 1 pulado;
  `src/features/intelligence` → 75 arquivos, 584 testes passando.
- Visual/e2e: **NÃO EXECUTADO** (Chromium bloqueado).
