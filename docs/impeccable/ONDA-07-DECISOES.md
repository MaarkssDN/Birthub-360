# Onda 07 — Decisões do dono do produto (12/12/2026)

Aplicação das deliberações do Marcelo sobre o PR #792. Status de cada item segue AGENTS.md §30.

| Decisão | O que foi feito | Status |
|---|---|---|
| #790 (OpenRouter/Cloudflare) considerado integrado | `main` (com #790) mesclado neste branch, sem conflito | IMPLEMENTADO |
| #793 fechar se não tiver nada exclusivo | Diff do #793 comparado ao `ci.yml` do `main`: tudo já coberto pelo #790. Fechado com comentário | IMPLEMENTADO |
| Custo incremental R$ 0 | Nenhuma chave, provedor ou chamada paga nova neste PR | VERIFICADO (diff) |
| Landing e login fora deste PR | Nada tocado em `src/features/landing/**` nem no login | VERIFICADO (diff) |
| Neon Lime deixa de ser cor de marca | `Button` `brand`/`lime`/`electric` → `bg-brand` + `text-on-brand`. `CommercialJourneyStream` (widget do Dashboard): `#D4F434`/`#A5C913`/`#C2E426` → tokens de marca. `DESIGN.md` registra a decisão | IMPLEMENTADO, TESTADO (unit) |
| Laboratório Visual só para dev e design | Seletor de propostas da home aparece em build de dev; em produção só com `VITE_ENABLE_VISUAL_LAB=true` e papel `ADMIN`. Filtros e busca continuam para todos | IMPLEMENTADO, TESTADO (unit) |

## Fora do escopo, registrado

- `--neon-lime` segue em `globals.css` (dono: Agente 33) só por compatibilidade; nenhum componente do app usa mais.
- `#D4F434` ainda aparece em componentes de marketing (`HeroMockup`, `BentoShowcase`, `StatsGrid`, `PricingSection`, `CtaBanner`, `Glow`), que hoje não são usados pelo app (só pelos testes) e pertencem à frente de landing; e na paleta própria do personagem Spark (`characterCatalogPillars.ts`), que não é cor de marca.
- Não existe papel "dev/design" no RBAC (`ADMIN`, `GESTOR`, `CLOSER`, `SDR`, `VISUALIZADOR`). Por isso o corte usa build de dev + `ADMIN`. Um papel ou flag por usuário seria decisão de produto (Agentes 97 e 27).
- `CommercialJourneyStream` mostra números fixos no código ("4,8M BRL", "34,8%", "96/100", "16 dias"). Isso conflita com AGENTS.md §25 (nenhuma métrica fabricada). Não alterado aqui: precisa de fonte real de dados (Squad 40/38).

## Verificação local

- `npx tsc --noEmit` → exit 0
- `npm run lint` → exit 0
- `npm run test:architecture` → exit 0
- `vitest run tests/unit/components tests/unit/features/home tests/unit/features/dashboard` → 76 arquivos, 515 passaram, 1 pulado
- Impeccable `detect`: 46 achados, nenhum nos arquivos desta onda (mesmo total da Onda 06)
- Navegador real, E2E e regressão visual: NÃO EXECUTADO localmente (download do Playwright bloqueado neste ambiente). Ficam com o CI do PR.
