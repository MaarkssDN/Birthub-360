# Onda 05 — polish, document

Data: 2026-12-12 · Base: `f063de4b`.

| Comando | Arquivo | Mudança |
|---|---|---|
| polish | `crm/components/KanbanColumn.tsx` | cabeçalho da coluna sem emoji de status (era `aria-hidden`; o nome da etapa já está escrito ao lado) |
| polish | `CrmBoardToolbar.tsx` | opções do filtro de temperatura sem emoji (🔥/🌤️/❄️); os valores enviados continuam "Quente"/"Morno"/"Frio" |
| document | `DESIGN.md` | canvas claro corrigido de `#F8FAFC` para `#F0EFE9`, o valor real de `--bg` em `globals.css:244` |
| document | `DESIGN.md` | nota: `--neon-lime` usado pelo `Button` está fora da paleta e aguarda decisão do dono do produto |
| document | `.claude/PILOTS.md` | entrada curta com os aprendizados desta rodada |

Fora desta onda, de propósito: os emojis da gaveta de detalhes do lead (`LeadDetailDrawer*`,
`leadDetailDrawer.constants.ts`) e do modal de importação Bitrix. São muitos pontos, alguns
carregam sentido (temperatura) e pedem um conjunto de ícones decidido antes de trocar.

## Verificação
- `npx tsc --noEmit` → exit 0.
- `npx biome lint`/`format` nos 2 arquivos → sem erro, sem diferença.
- `vitest` tests/unit/features/crm + CrmBoardToolbar → 22 arquivos, 169 testes passando.
