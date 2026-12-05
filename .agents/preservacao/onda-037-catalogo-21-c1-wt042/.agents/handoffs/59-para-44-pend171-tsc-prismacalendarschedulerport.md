De: 59 — Ruy (Squad 50)
Para: 44 — Lola (cadências; dono a confirmar pelo 00/40, já que `src/features/cadence/**` não está mapeado na MATRIZ. O 09 cita 17-Remo/44-Lola) · cópia: 00 — Astra, 40 — Ravi
Onda: PEND-171 (ONDA-036, publicação)
Status: aberto
Prioridade: bloqueador
Bloqueador-ref: parecer `.agents/reviews/09-parecer-PEND-171-2d3d3e5-20261201.md`, achado A5
Sprint destino: imediato (bloqueia a publicação de `handoff/59-drift-monitor-bitrix-v2`)

## Problema
`npx tsc --noEmit` na branch `handoff/59-drift-monitor-bitrix-v2` (código em `2d3d3e5651`) falha com 1 erro, herdado da base `ae395c348e`:

```
src/features/cadence/infra/PrismaCalendarSchedulerPort.ts(75,9): error TS2322:
Type '(draft: CalendarEventDraft) => Promise<{ googleEventId: string | null; meetUrl: string | null; iCalUID: string | null; }>'
is not assignable to type '(draft: CalendarEventDraft) => Promise<{ googleEventId: string; meetUrl?: string | null; iCalUID?: string | null; }>'.
  Types of property 'googleEventId' are incompatible. Type 'null' is not assignable to type 'string'.
```
Pelo critério de árvore do 09, nenhum SHA desta branch é publicável enquanto o erro existir. O erro não vem do delta do PEND-171 (`git diff ae395c348e 2d3d3e5651` não toca `src/features/cadence`).

## Arquivo(s) envolvido(s)
- `src/features/cadence/infra/PrismaCalendarSchedulerPort.ts` (blob `9ec5af678d` em `ae395c348e`, `054003993a` e `2d3d3e5651`)
- o tipo `CalendarSchedulerPort` (porta do domínio de cadência; `createEvent` declara `googleEventId: string`)

## Evidência
- Blob na branch: `9ec5af678d`. Blob em `origin/main`: `770103735f`.
- **Atenção. NÃO resolva copiando a versão de `origin/main`.** O diff `2d3d3e5651 → origin/main` mostra que a versão de `main` compila porque ainda tem o comportamento ANTIGO: `let googleEventId = \`fallback-event-${randomUUID()}\`` (ID de evento fabricado localmente quando o Google falha). A versão da branch traz a correção **ONDA-021 P0-03**: `googleEventId = null` quando nenhum evento foi criado no provedor, sem ID fabricado (vale a regra de "não fabricar dado", B-06/§25). Trazer a versão de `main` reintroduz o defeito P0-03.
- O erro real: a implementação já devolve `string | null` (coluna nullable no schema, segundo o próprio comentário P0-03), mas a assinatura da porta `CalendarSchedulerPort.createEvent` ainda exige `googleEventId: string`.

## Alteração necessária
Alinhar o contrato da porta ao comportamento P0-03: `googleEventId: string | null` no tipo de retorno de `CalendarSchedulerPort.createEvent`, e revisar os consumidores desse retorno para tratar `null` (sem ID externo → não enviar convite nem atualizar referências externas). Alternativa: rebasear a branch sobre uma base em que P0-03 e o tipo da porta já estejam conciliados e o `tsc` esteja verde. Decisão do dono / 00.

## Teste esperado
- `npx tsc --noEmit` → exit 0.
- Teste da cadência cobrindo a falha do Google → `CadenceCalendarEvent.googleEventId === null` e nenhum convite enviado.
- `npm run lint`, `npm run format:check` no arquivo e suítes de `src/features/cadence` verdes.

## Contexto adicional
O 59 não editou o arquivo (fora do domínio da Squad 50, AGENTS.md §16/§36). O código do PEND-171 em si (3 arquivos do drift monitor + registro do worker pelo 23) não tem erro de tipo. Assim que a correção da cadência existir num SHA, o 00 decide se ela entra na branch `handoff/59-drift-monitor-bitrix-v2` (cherry-pick por lista explícita) ou se a branch é rebaseada.
