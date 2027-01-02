# Copiloto comercial contextual — Agente 74 (Luca)

Primeira fatia executável do copiloto contextual, sobre a pilha da Ada 72
(matriz de autonomia + catálogo no bootstrap + `toolContext` derivado da sessão).

## O que esta fatia fecha

A Ada deixou registrado que faltava o chamador real do gateway: nenhuma rota
passava `toolContext`, então nenhuma tool era anunciada. Esta fatia é esse
chamador:

- `POST /api/copiloto-ia/contextual-assistant` (autenticado, `COPILOTO_IA_ROLES`,
  limitador de IA por organização);
- aba **Assistente contextual** no painel do Copiloto IA (página e dock), com
  seletor de superfície comercial (CRM, prospecção, gestão, pipeline, agenda,
  métricas) e contexto do registro ativo da tela — lead, empresa, contato ou
  negócio; `leadId` explícito da rota/dock vence o registro ativo e documento
  não vira contexto. O rótulo do registro é só exibição na UI: ao backend vão
  apenas superfície, tipo e id, nunca permissão;
- serviço em `src/features/ai-copilot/` (propriedade do Luca), superfície HTTP/UI
  em `src/features/copiloto-ia/`, contrato em
  `src/shared/contracts/contextualCopilot.contract.ts`, composição em
  `src/shared/di/setup.ts`.

## Contrato da requisição

```json
{
  "message": "Qual é o próximo passo com este lead?",
  "history": [{ "role": "user", "content": "Ele pediu proposta ontem." }],
  "context": { "surface": "crm", "entityType": "lead", "entityId": "<id>" }
}
```

- `message`: obrigatória, até 4.000 caracteres.
- `history`: opcional; só `user`/`assistant`, janela das 8 mensagens recentes,
  até 2.000 caracteres cada. Histórico nunca vira mensagem `system`.
- `context.surface`: `crm`, `prospeccao`, `gestao`, `pipeline`, `agenda` ou
  `metricas`. `entityType` (`lead`, `company`, `contact`, `deal`) e `entityId`
  só juntos.
- `organizationId`, `tenantId`, `role` (RBAC), `toolContext`, `allowedTools` e
  `grantedPermissions` no corpo/contexto/histórico são **rejeitados** (400):
  organização, papel e permissões vêm só da sessão autenticada.

## Matriz de autonomia aplicada

Nenhuma política nova foi criada. O serviço deriva o `toolContext` com
`deriveToolContextFromSession` (Ada 72) e chama
`getAiModel('local-llama3-fast', 0.2, 'copiloto-comercial-contextual', { toolContext, maxToolRounds: 4 })`.
O gateway anuncia só tools liberadas para a sessão e o adaptador da Ada aplica:

- leitura de leads/contatos/empresas, pipeline, agenda e métricas: automática;
- proposta/mensagem/documento: somente rascunho;
- dado cadastral, estágio, e-mail/WhatsApp, ligação e agendamento externo:
  aprovação humana (`approval_required`, sem executar);
- financeiro, exclusão e permissão: bloqueados;
- tarefa/nota interna: comportamento mais restritivo atual da tool (proposta).

Sem tool liberada para a sessão, ou com tenant divergente do derivado, o
serviço falha fechado (403) antes de chamar o modelo.

## Limites declarados desta fatia

- Base é a pilha local da Ada (`c6482e30`), ainda não integrada à `main`;
  publicação/merge seguem o fluxo próprio (G4 Silas + CI), fora desta fatia.
- Limitador do endpoint usa store em memória (por processo), mesmo desenho
  local de `commercial-intelligence`; compartilhar via Redis é evolução dos
  limitadores (Tália 25), sem mudar a cota.
- Continuidade da conversa só na sessão do navegador (`sessionStorage`, nunca
  `localStorage`), isolada por registro em foco, teto de 40 mensagens e botão
  **Limpar conversa**; fechar a aba apaga. Persistência no servidor e streaming
  ficam para fatias seguintes.
- Dados de teste são sintéticos; produção segue NO-GO e custo R$ 0.
