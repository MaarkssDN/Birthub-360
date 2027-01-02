De: 13 — Nilo
Para: 11 — Pietro (cc 70 Orion, 12 Vera, 10 Mara)
Onda: C28
Status: aberto
Prioridade: alto
Bloqueador-ref: B-10
Sprint destino: próxima
Dono da resposta: 11 Pietro
Dono do insumo: 13 Nilo (este handoff)
Base/HEAD: main fa85e988db7702f329f3987a7a67deefcdea69fb
Última ação comprovada: auditoria C28 via conector GitHub em 2027-01-02
Próximo passo e previsão: Pietro decidir registro das tabelas do checkpointer; sem previsão de data

## Problema
Tabelas criadas fora do Prisma (PostgresSaver/LangGraph) escapam do gate de
cobertura RLS, que só enxerga models do `prisma/schema.prisma` com
`organizationId`/`tenantId`. Qualquer tabela futura criada por biblioteca externa
repetirá o buraco silenciosamente.

## Arquivo(s) envolvido(s)
- `prisma/schema.prisma` (dono: 11) — ou registro equivalente fora do schema
- `scripts/security/check-rls-coverage.ts` (dono: 13, aguarda a decisão)

## Evidência
`src/lib/ai/checkpointer.ts` ("SEM RLS", pool próprio); gate atual baseado em
models do schema (ver `docs/security/RLS_COVERAGE_MATRIX.md`).

## Alteração necessária
Decidir e registrar: (a) models `@@ignore` das tabelas do checkpointer no schema, ou
(b) lista declarativa de "tabelas externas tenant-bearing" consumida pelo gate do 13.
Com a decisão, 13 estende `check-rls-coverage.ts` para falhar se tabela externa
declarada não tiver ENABLE+FORCE+policy nas migrations. Também confirmar com 70
como o pool do checkpointer setará `app.current_tenant_id` por operação
(pré-requisito da migration do handoff 13→12).

## Teste esperado
Gate `verify:rls-coverage` falha ao remover a policy de uma tabela externa
declarada (mutação) e passa com a policy presente.
