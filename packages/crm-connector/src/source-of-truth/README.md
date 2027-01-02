# Fonte-da-verdade configurável (N16)

Cliente decide quem manda por entidade — e, se precisar, por campo: o Birthub
ou o CRM externo conectado. Sem essa decisão, o sync bidirecional trata os
dois lados como iguais e uma edição no lado "errado" pode sobrescrever o
sistema que o cliente considera oficial.

## Regras

- `birthub` — Birthub manda: mudança vinda do CRM não importa; vira **drift
  sinalizado** (nunca sobrescreve, nunca some em silêncio).
- `crm` — CRM manda: edição no Birthub não é enviada; o campo fica
  **somente-leitura** aqui e o drift fica registrado.
- `bidirectional` — os dois mandam (padrão): conflito é decidido pelo merge
  de três vias do N12 (`sync-conflicts`), nunca aqui.

Precedência: campo > entidade > padrão da conexão > `bidirectional`.

## Uso

- `resolveAuthority(config, entityKind, field?)` — quem manda e de onde veio a regra.
- `planFieldSync(config, { entityKind, field, origin })` — destino de uma
  mudança: `propagate`, `block-local-edit` ou `ignore-remote-change`, com
  explicação em pt-BR para tela/log.
- `applyAuthorityToRecord(config, record)` — aplica ao registro inteiro:
  campo com dono fica com o valor do dono, divergência do outro lado vira
  `driftFields`, bidirecional divergente vai para `pendingBidirectionalFields`
  (entrada do N12). Registro de outro tenant/conexão é erro.
- `diffSourceOfTruthConfigs(antes, depois)` — trocar quem manda lista as
  mudanças e marca `requiresReconciliation` (backfill/reconciliação guiada,
  N13) antes de valer: nunca troca silenciosa.
- `summarizeSourceOfTruth(config)` — resumo em pt-BR para a tela de conexão.

Módulo puro: sem rede, sem banco, sem relógio próprio. Quem chama persiste a
configuração e a trilha (nomes de campo e autoridade, nunca valores/PII).
Configuração inválida falha fechado.
