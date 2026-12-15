De: 28 — Milo
Para: 11 — Pietro, 12 — Vera, 97 — Rocco (cópia 00 — Astra, 21 — Zara, 40 — Ravi)
Onda: Blueprint 45 item 28 / etapa 1 CSV nativo
Status: aberto
Prioridade: normal
Bloqueador-ref: nenhum (etapa 1 entregue sem migration)
Sprint destino: a definir pelo 00

## Problema

A etapa 1 da importação CSV nativa (Lead+Contato) foi entregue sem migration
(schema/migrations são dos Agentes 11/12). Três pontos dependem de donos:

1. **Histórico de lote em AuditLog** (`entity=CsvImportBatch`, IDs criados em
   `details.afterState`, sem PII) é o mecanismo transitório de
   histórico/reversão. O desenho definitivo pede tabela própria
   `ImportBatch` (+ itens por linha) com retenção definida — decisão de
   schema/migration dos Agentes 11/12, com LGPD do Agente 07.
2. **GESTOR "escopo administrado"** (decisão Marcelo 2026-12-12): não existe
   vínculo gestor→equipe no modelo `User`; hoje o escopo efetivo do GESTOR é
   a organização. Modelar equipe/escopo é decisão de RBAC (Agente 97) +
   schema (11), não invenção do importador.
3. **CLOSER "permissão específica"**: o RBAC canônico é por papel, sem
   permissões granulares (`src/lib/auth/authorization.ts`). A etapa 1 trata
   CLOSER como importador de escopo limitado (create-only, dono = ator),
   igual ao SDR. Permissão granular de verdade exige desenho do Agente 97.

## Arquivo(s) envolvido(s)

- `src/features/onboarding/import/csvImport.service.ts` (permissões/políticas)
- `src/features/onboarding/import/csvImport.prisma.ts` (histórico via AuditLog)
- `prisma/schema.prisma` (somente leitura nesta etapa)

## Evidência

Decisões do Marcelo de 2026-12-12 (CSV agora/XLSX 2ª etapa/XLS adiado;
duplicidades ignore/update/manual_review; permissões por perfil) e despacho
do Agente 00 (etapa 1 Lead+Contato reutilizável, clone `birthub360-milo-csv`).

## Alteração necessária

Avaliar tabela `ImportBatch`, modelo de escopo de GESTOR e permissão granular
de importação; registrar decisão antes da etapa 2 (XLSX).

## Teste esperado

Migração com backfill opcional do histórico AuditLog; testes de tenancy do
escopo de GESTOR; teste de permissão granular negando CLOSER sem concessão.

## Contexto adicional

Nada aqui bloqueia a etapa 1. Reversão atual soft-deleta só o que o lote
criou e nunca apaga empresa com contato/lead vivo restante.
