# src/mobile — Squad 80

## N81 · Telas críticas no mobile (`criticalScreens.ts`)

Contrato puro das três telas críticas do vendedor no celular — pipeline
(`/app/crm`), tarefas (`/app/activities`) e inbox (`/app/mesa-tratamento`,
gated ADMIN/GESTOR/CLOSER/SDR como na rota) — com resolução de deep
link/push, modelo da barra de navegação inferior (ordem fixa, ativo, badge
99+, aria-label pt-BR) e guarda de paridade de rotas.

Integração pendente (handoff): componente da barra inferior no shell é do
31 Noa (`src/components/layout/AGENTS.md` — outros agentes não alteram a
navegação principal); push/deep link consomem `resolveCriticalScreen`
(84 Pia). Autorização real segue no backend/RequireRole — aqui é só
visibilidade, fail-closed para papel ausente/desconhecido na tela gated.
