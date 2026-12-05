- De: 100-Catarina (sessão secundária ONDA-034)
- Para: 11-Pietro (Schema Prisma — `prisma/schema.prisma`)
- Onda: ONDA-034
- Status: aberto
- Prioridade: alto

## Problema

`swarmAudit.service.ts` escreve em `prisma.swarmAuditLog`, modelo **inexistente no
`prisma/schema.prisma`** (existe apenas migration SQL crua — ONDA-014 T01). Consequência:
a escrita de auditoria do enxame falha silenciosamente e `/api/agent/audit-logs` deve
retornar 500. Detectado pela ONDA-034 ao consolidar órfãos da ONDA-014; não reverificado
em runtime nesta sessão (sem execução de testes disponível).

## Arquivo(s) envolvido(s)

- `prisma/schema.prisma` (dono: Agente 11)
- `src/features/intelligence/**/swarmAudit.service.ts` (consumidor — Squad 70)
- Migration crua correspondente (localizar e reconciliar com o schema)

## Alteração necessária

Adicionar o modelo `SwarmAuditLog` ao schema Prisma de forma consistente com a migration
SQL existente (ou gerar migration de reconciliação se o SQL cru divergir). Verificar RLS/
tenancy do modelo conforme política de auditoria.

## Teste esperado

`npx prisma validate` + `prisma migrate deploy` em banco de teste; endpoint
`/api/agent/audit-logs` retorna 200 com registros gravados.

## Contexto adicional

- Relatório: `32-ONDAS-DE-EXECUCAO/ONDA-014/RELATORIOS/ONDA-014-T01-swarm-governanca.md` §achados.
- Relacionado: `src/lib/agents/**` é kit genérico sem consumidores de produção
  (CANDIDATO_A_REMOCAO no inventário ONDA-034) — a decisão sobre o destino do kit pode
  afetar a necessidade do modelo; alinhar com 71-Clara antes de criar schema para código
  possivelmente morto.

## Resolução
(Preenchido pelo destinatário.)
