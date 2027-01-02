# Run — 74 Luca · copiloto superfícies e registro ativo (2026-12-13)

- Missão: 85 (central Orquestração de Missões), fatia pós-G4 `2a1b45c7`
  (APROVADO COM RESSALVAS, parecer id 72).
- Clone: `~/workspace/birthub360-luca-copiloto-comercial`
- Branch: `agente/74-copiloto-superficies` sobre `2a1b45c7`
- Lock: `src/features/copiloto-ia/components/**` + docs do copiloto.
  `AssistantsDock` (Noa 31) intocado: o painel lê o `ActiveRecordContext`.

## Entrega

- Seletor de superfície na aba Assistente contextual: CRM, prospecção, gestão,
  pipeline, agenda e métricas, com sugestões próprias por superfície.
- Contexto do registro ativo completo: lead, empresa, contato ou negócio.
  `leadId` explícito (rota/dock) vence; documento não vira contexto.
- Rótulo do registro é só exibição; ao backend vão superfície, tipo e id.
  Superfície orienta a leitura e não amplia permissões (matriz Ada intacta).

## Gates

- Testes: aba + núcleo contextual 21/21.
- Lint dos arquivos tocados: limpo. Typecheck direcionado dos componentes
  tocados: exit 0. `test:architecture`: exit 0.
- Typecheck completo: não executado nesta fatia (OOM exit 137 na fatia
  anterior; prova no CI, ressalva do G4). Build não executado nesta fatia.
- Sem push/PR/merge, R$ 0, produção NO-GO, dados sintéticos nos testes.
