# Impeccable · Onda 01 — Estado inicial (antes de qualquer alteração)

Data: 2026-12-12 · Branch de trabalho: `claude/project-thread-7kxryi` · Base: `7f34e45d` (main, merge da PR #746)
Ambiente: container de nuvem (Linux x64, Node 22.23.5, npm 10.9.9, Docker 29 e psql 16 instalados).
Status geral: NÃO EXECUTADO para testes (ver "Comandos de verificação"). Este arquivo é só inventário.

## Skill Impeccable
- Presente no repositório: `.claude/skills/impeccable/` (SKILL.md v4.8.0, launcher `scripts/impeccable`, engine 0.1.18).
- Comandos documentados na versão instalada: init, document, extract, shape, critique, audit, polish, bolder,
  quieter, distill, harden, onboard, animate, colorize, typeset, layout, delight, overdrive, clarify, adapt,
  optimize, live, generate. Todos os comandos pedidos na missão existem.
- Engine: só há binário `bin/windows-x64`. No Linux o launcher baixaria `impeccable-linux-x64`
  de `github.com/pbakaus/impeccable/releases` (tag `engine-v0.1.18`), conferindo o SHA-256 em
  `engine-checksums.txt`. Download NÃO feito: aguarda autorização. Até lá vale o caminho
  "Launcher unavailable" do SKILL.md (ler PRODUCT.md e DESIGN.md diretamente).
- `.impeccable/config.json`: 3 exceções de detector já registradas (inter, gradient-text em globals.css,
  border-accent no LoginScreen). Hook `.github/hooks/impeccable.json` aponta para caminho Windows local.

## Fontes de verdade lidas
`CLAUDE.md`, `AGENTS.md`, `docs/orchestration/PROTOCOLO.md`, `PROTOCOLO_QUALIDADE_E_ACEITE.md`,
`.claude/CLAUDE.md` (constituição de design), `DESIGN.md`, `PRODUCT.md`, `.claude/PILOTS.md`.

## Identidade visual vigente (preservar)
- Paleta neon Design Language v2.0: Azul `#00D4FF`, Rosa `#FF2D9B`, Dourado `#FFC107`; fundos `#0D0D0D` (dark).
  Tokens em `src/styles/globals.css` (`@theme`), `src/styles/official-identity.css`, `src/config/brand.ts`.
- CSS adicional: `aurora-glass.css`, `design-v2.css`, `motion-v2.css`, `page-accents/`.
- Tipografia self-hosted (`public/fonts/`): Sora (display), Inter (interface), IBM Plex Mono (dados).
- Regras duras: `bg-brand` sempre com `text-on-brand`; títulos neon no tema claro usam variantes AA (A11Y-001).
- Divergência documental a resolver (não altera código): DESIGN.md lista canvas claro `#F8FAFC`;
  `.claude/CLAUDE.md` cita `#f0efe9`. Fonte de verdade para decidir: tokens reais em `globals.css`.

## Restrição de governança encontrada (DECISÃO HUMANA)
`PRODUCT.md` e `DESIGN.md`: "É expressamente proibido alterar a Landing Page e a Tela de Login."
A missão Impeccable lista a landing page como prioridade. Até decisão do Marcelo, landing
(`src/features/landing/**`, `/`, `/welcome`, `/landing-new`) e login (`/login`, `LoginScreen.tsx`) ficam fora.

## Rotas
- Públicas (`src/App.tsx`): `/`, `/welcome`, `/landing-new`, `/privacy`, `/terms`, `/privacidade/dsr/verificar`,
  `/privacidade/dsr/acompanhamento`, `/select-brand` (redirect), `/login`, `/reset-password`, `/book/:slug`,
  `/hub`, `/social-selling`, `/setup`, `/design-lab/*` (3), `/app/*`, `*`.
- Autenticadas (`src/components/layout/AppLayout.tsx`, ~73 rotas): home, dashboard, workspace, prospect, crm,
  crm360, mesa-tratamento, signals-risks (+radar, deal-risks), intelligence (+elite-agent, pending-actions),
  copiloto_ia, companies, contacts, activities, dialer/*, voice-hub/*, outbound/*, cadence, playbooks, jornadas,
  processos, roteiros, chatbook, roleplay, gamification, qualification_matrix, objections_matrix,
  topic_training, bitrix, reports, integrations, knowledge, analytics, winloss, war-room,
  market-intelligence/*, propostas, commercial_intelligence, daily-plan, sdr-diagnostic, calendar,
  notifications, automations, usage, editor, team, module-access, settings/*, failover, resilience,
  forecast, metas, pipeline_ponderado, settings_* (9), characters.
- Não existe rota de "Dojo" nem de catálogo de agentes com esse nome; o mais próximo é roleplay/characters
  e intelligence/elite-agent (hipótese a validar, não inventar).

## Componentes e tamanho
- 600 arquivos `.tsx` em `src/`; 104 em `src/components/ui/`; 55 pastas em `src/features/`.
- Primitivos citados pela constituição: Button, Card, Badge, Dialog, Drawer, EmptyState, Skeleton,
  Pagination, Timeline, Toaster; marca em `src/components/brand/BirthHubLogo.tsx` (arquivo gerado).
- Estado de tela padronizado: `<OperationalStateContainer>` (loading, empty, error, stale).

## Evidências visuais existentes (antes)
- `tests/e2e/visual.spec.ts-snapshots/`: goldens linux e win32 de contact-form, crm-board, dashboard (claro/escuro).
- `visual-regression/` (baselines + `visual.spec.ts`). Não foram recapturados nesta sessão.

## Estado Git
- Branch `claude/project-thread-7kxryi` criado a partir de `main` em `7f34e45d`. Working tree limpa
  (sem alterações locais preexistentes). Remoto: `origin/main`, `origin/claude/project-thread-7kxryi`.

## Comandos de verificação disponíveis (package.json)
`typecheck`, `lint` (Biome), `lint:ci`, `test:architecture`, `test:unit`, `test:integration`, `test:e2e`,
`test:visual`, `build`, `verify:integrations`, `verify:ai`, `check:bundle-budget`.
- Dependências instaladas a partir do `package-lock.json` depois do sim do Marcelo (12/12). Postgres 16 + pgvector local
  (porta 5434) e Redis locais criados só para os testes; migrações aplicadas com `prisma migrate deploy`.

### Resultados de base (antes de qualquer mudança de código, commit `fa49da59`)
| Comando | Resultado | Tempo |
|---|---|---|
| `npm run typecheck` | exit 0 | 72s |
| `npm run lint` | exit 0 | 3s |
| `npm run test:architecture` | exit 0 | 19s |
| `npm run test:unit` (1132 arquivos, serial) | exit 0 | 1175s |
| `npm run build` (+ `verify:pwa-precache`) | exit 0 | 34s |
| `npm run test:e2e` / `test:visual` | **NÃO EXECUTADO**: o download do Chromium está bloqueado neste ambiente | — |
| `npm run test:integration` | **NÃO EXECUTADO** nesta onda | — |

Nenhuma falha preexistente nos gates executados. Os arquivos `tsc_diag.txt` e `unit_diag.txt` do
repositório são de execuções antigas e não foram usados como base.

## Governança aplicável
- Propriedade (AGENTS.md §15): `src/components/ui/**`, `src/styles/**` → 33 Célia; `src/App.tsx`,
  `src/components/layout/**` → 31 Noa; `src/features/landing/**` → 36 Léo; `src/features/crm/**` → Squad 40.
- Toda entrega precisa de parecer do auditor independente (09 Silas) em `.agents/reviews/`.
- Sem push, merge ou deploy sem autorização do Marcelo.
