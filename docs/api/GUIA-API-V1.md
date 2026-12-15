# Guia de integração — API v1 por API key

Superfície máquina-a-máquina do Birth Hub 360º sob `/api/v1/*`, autenticada
por API key de tenant com escopos explícitos. A especificação executável é
[`../openapi.yaml`](../openapi.yaml) (paths `/v1/*`); este guia explica o
contrato de uso. Todos os exemplos são sintéticos — nunca use chave real em
documentação, log ou repositório.

## Pré-requisito: ativação controlada (desligada por padrão)

Montar as rotas não ativa nada. O acesso por API key só funciona com as
**duas** travas ligadas, e ambas nascem desligadas:

1. **Kill switch global do operador** — variável de ambiente
   `API_KEY_ACCESS_ENABLED=true` no servidor.
2. **Feature flag da organização** — `API_KEY_ACCESS_ENABLED` habilitada
   para a organização dona da chave (override por organização; o ADMIN
   administra a flag da própria org em `/api/feature-flags`).

Ligar as travas é decisão separada de ativação; este guia não promete
disponibilidade. O ADMIN consulta o estado das travas, o catálogo de
escopos e o resumo de chaves legadas em
`GET /api/api-keys/activation-status` (somente leitura) ou na tela
**Configurações → Chaves de API**. Com qualquer trava desligada, toda
chave é negada com `403` sem apagar nada.

## Autenticação

Envie a chave (`bhk_…`) em um dos headers:

```http
x-api-key: bhk_SUBSTITUA_PELA_SUA_CHAVE
```

ou, equivalentemente:

```http
Authorization: Bearer bhk_SUBSTITUA_PELA_SUA_CHAVE
```

A organização é resolvida **só da chave**. Não envie `organizationId` em
query nem em corpo — é rejeitado com `400`. Recurso de outra organização
responde `404`, sem vazar existência.

## Escopos

Cada chave carrega escopos explícitos; lista vazia e curinga `*` não dão
acesso (chaves legadas assim estão inertes e aparecem sinalizadas para o
ADMIN). Catálogo concedível hoje:

| Escopo | Permite |
|---|---|
| `leads:read` | Listar e detalhar leads |
| `leads:write` | Criar e atualizar leads |
| `contacts:read` | Listar e detalhar contatos |
| `deals:read` | Listar negócios e itens de um negócio |
| `deals:write` | Adicionar item e mover etapa de negócio |
| `reports:read` | Relatórios agregados da organização |

`webhooks:manage` é **reservado**: nome conhecido, ainda não concedível a
nenhuma chave (não existe superfície de webhooks na v1). Pedir escopo fora
do catálogo na criação é rejeitado. Conceda o mínimo necessário — uma
chave só de leitura não deve carregar escopo de escrita.

## Rotas por escopo

| Método e rota | Escopo |
|---|---|
| `GET /api/v1/leads` | `leads:read` |
| `GET /api/v1/leads/{id}` | `leads:read` |
| `POST /api/v1/leads` | `leads:write` |
| `PUT /api/v1/leads/{id}` | `leads:write` |
| `GET /api/v1/contacts` | `contacts:read` |
| `GET /api/v1/contacts/{id}` | `contacts:read` |
| `GET /api/v1/deals` | `deals:read` |
| `GET /api/v1/deals/{leadId}/items` | `deals:read` |
| `POST /api/v1/deals/{leadId}/items` | `deals:write` |
| `PUT /api/v1/deals/records/{id}/stage` | `deals:write` |
| `GET /api/v1/reports/overview` | `reports:read` |
| `GET /api/v1/reports/dashboard` | `reports:read` |
| `GET /api/v1/reports/sales-summary` | `reports:read` |
| `GET /api/v1/reports/cohort` | `reports:read` |

Método não listado numa rota (ex.: `DELETE`) não está montado e responde
`404`. Fora da superfície v1: exportação, exclusão, importação,
enriquecimento, atualização em lote, conversão lead→negócio, escrita de
contatos e relatórios de heatmap/timeline/export.

Limites de escrita que valem sempre:

- `owner` no corpo de lead é `400` — a atribuição é da organização
  (round-robin), não do integrador.
- **Fechar negócio por chave é recusado** (`403`): status
  `"Negócios Ganhos"` em lead ou mover para a etapa de fechamento exige
  confirmação humana no CRM.

## Paginação

Listas (`leads`, `contacts`, `deals`) aceitam `page` e `limit`:
`page` padrão 1, `limit` padrão 50 e **máximo 200** (acima disso é
limitado a 200, não é erro; valor inválido cai no padrão). Leads e
negócios também aceitam os filtros `q` e `status`.

```bash
curl -s "https://SEU-DOMINIO/api/v1/leads?page=1&limit=50" \
  -H "x-api-key: bhk_SUBSTITUA_PELA_SUA_CHAVE"
```

## Escritas e idempotência

Toda escrita (`POST`/`PUT`) exige o header `X-Idempotency-Key`
(string não vazia, até 255 caracteres) — sem ele, `400`. Gere uma chave
nova por intenção de mutação (ex.: UUID) e reuse a mesma em retry da
mesma intenção:

- Mesma `X-Idempotency-Key` + mesmo payload → repete a resposta 2xx
  original com header `X-Idempotent-Replay: true`, sem novo efeito.
- Mesma chave + payload diferente → `409`
  (`IDEMPOTENCY_KEY_CONFLICT`); gere outra chave para a nova mutação.
- Tentativa que falhou (4xx/5xx) não consome a chave: corrija e repita
  com a mesma.
- A chave é isolada por organização e expira em 24h (armazenamento em
  memória por processo nesta iteração).

```bash
curl -s -X POST "https://SEU-DOMINIO/api/v1/leads" \
  -H "x-api-key: bhk_SUBSTITUA_PELA_SUA_CHAVE" \
  -H "X-Idempotency-Key: 3f6b2c1e-0000-4000-8000-000000000001" \
  -H "Content-Type: application/json" \
  -d '{"title":"Lead sintético de integração","source":"api-v1"}'
```

```bash
curl -s -X POST "https://SEU-DOMINIO/api/v1/deals/LEAD_ID/items" \
  -H "x-api-key: bhk_SUBSTITUA_PELA_SUA_CHAVE" \
  -H "X-Idempotency-Key: 3f6b2c1e-0000-4000-8000-000000000002" \
  -H "Content-Type: application/json" \
  -d '{"name":"Item sintético","quantity":1,"unitPrice":100}'
```

## Rate limit

Janela fixa de 1 minuto, dois tetos simultâneos: **300 requisições por
chave** e **1.000 por organização** (soma das chaves). Exceder qualquer
um responde `429` com header `Retry-After` (segundos) e
`details.retryAfterSeconds` no corpo. Respeite o `Retry-After` com
backoff; não retente em laço apertado.

## Erros

Erros seguem o envelope padrão da API com campos RFC 7807
(`type`/`title`/`status`/`detail`/`instance`, `instance` sem query
string). Decida pelo `code` estável, não pelo texto:

```json
{
  "success": false,
  "error": "API key inválida, revogada ou expirada.",
  "code": "UNAUTHORIZED",
  "retryable": false,
  "requestId": "req_sintetico",
  "type": "https://api.birthhub360.com/errors/unauthorized",
  "title": "API key inválida, revogada ou expirada.",
  "status": 401,
  "detail": "API key inválida, revogada ou expirada.",
  "instance": "/api/v1/leads"
}
```

| Status | Quando | `code` |
|---|---|---|
| `400` | Corpo/query inválidos, `organizationId`/`owner` enviados, escrita sem `X-Idempotency-Key` | `VALIDATION_ERROR` |
| `401` | Chave ausente, inválida, revogada ou expirada — **genérico de propósito**: a resposta não distingue o motivo | `UNAUTHORIZED` |
| `403` | Trava desligada, organização não habilitada, escopo insuficiente ou fechamento de negócio por chave | `FORBIDDEN` |
| `404` | Recurso inexistente ou de outra organização; método não montado | `NOT_FOUND` |
| `409` | `X-Idempotency-Key` reutilizada com payload diferente | `IDEMPOTENCY_KEY_CONFLICT` |
| `429` | Rate limit por chave/organização (ver `Retry-After`) | `RATE_LIMITED` |

Guarde o `requestId` ao reportar um problema — é o identificador que o
operador usa para rastrear a requisição.

## Ciclo de vida da chave (ADMIN)

- Criação, listagem e revogação são do ADMIN da organização, na tela
  **Configurações → Chaves de API** (ou `POST/GET/DELETE /api/api-keys`
  com sessão de ADMIN). Na criação, escolha escopos do catálogo e,
  opcionalmente, expiração em dias (1 a 3.650).
- A chave bruta é exibida **uma única vez** na criação; no servidor fica
  só o hash. Perdeu, revogue e crie outra — não há recuperação.
- **Rotação**: crie a chave nova, atualize o integrador, revogue a
  antiga. Revogação é imediata.
- Prefira expiração definida e escopo mínimo; uma chave por integrador
  facilita revogar sem derrubar os demais.
- Negações e escritas por chave ficam na trilha de auditoria da
  organização, consultável pelo ADMIN na mesma tela.

## Painel do ADMIN (Configurações → Chaves de API)

A aba **Chaves de API** é só do ADMIN da organização e mostra apenas dados
da própria organização. Ela **não ativa nada**: exibe o estado das três
travas (kill switch global do operador, flag da organização e acesso
efetivo, que só é ligado com as duas), mas ligar qualquer uma é decisão
separada — o kill switch é variável de ambiente do operador e a flag da
organização é administrada em Feature Flags. Os mesmos resumos abaixo vêm
de `GET /api/api-keys/activation-status` (somente leitura), que traz
`generatedAt` — o instante em que a fotografia dos resumos foi gerada,
exibido na tela como “Resumos atualizados em <data/hora local>”. O botão
**Atualizar** recarrega status, lista e auditoria mantendo busca e filtros
vigentes (a auditoria volta à primeira página do filtro vigente); não há
atualização automática. Para quem usa leitor de tela, o resultado é
anunciado na mesma região de anúncio dos filtros, sem duplicar os textos
visíveis: no sucesso, “Painel atualizado em <data/hora>. N chaves no
total, M utilizáveis. K eventos de auditoria carregados.” — com as
contagens da fotografia nova e a hora omitida se o `generatedAt` não for
válido; se só a auditoria falhar, o anúncio avisa que ela não pôde ser
recarregada e que os eventos anteriores foram mantidos. Na falha, anuncia
“A atualização falhou: <mensagem> Os dados exibidos e os filtros foram
preservados.” Repetir o **Atualizar** reanuncia o resultado; a carga
inicial da tela não anuncia. Nenhum aviso do painel dispara notificação ou
alerta automático: tudo aparece só nesta tela, e nenhuma revogação é
automática.

### Conceitos usados nos resumos

- **Utilizável**: chave não revogada, não expirada (`expiresAt <= agora`
  é expirada) e não legada inerte.
- **Legada inerte**: chave sem nenhum escopo concedível — escopos vazios,
  curinga `*` ou só escopos fora do catálogo/reservados. Não concede
  acesso. Chave mista (um escopo válido + inválidos) **não** é inerte: o
  válido concede e os inválidos aparecem sinalizados na lista, sem
  conceder nada.

### Resumos exibidos

| Resumo | Janela | Semântica |
|---|---|---|
| Legadas inertes | — | Quantas chaves da organização são legadas inertes; orientação é revogar e recriar com escopos explícitos |
| Revogadas | — | Quantas chaves da organização estão revogadas (`legacySummary.revoked`, mesma listagem isolada por organização, sem consulta nova), de quantas no total; linha informativa só quando há revogada, sem tom de alerta |
| Expiração | 30 dias | Não revogadas expirando nos próximos 30 dias (limite incluso) e já expiradas ainda não revogadas; revogada não conta. Badge por chave: “Expira em X dias”/“Expirada” |
| Sem uso recente | 90 dias | Só utilizáveis: nunca usadas criadas há **mais de** 90 dias (chave nova sem uso não conta) e com último uso anterior a 90 dias; exatamente 90 dias ainda não conta |
| Negações recentes | 7 dias | Eventos de acesso negado da organização, agrupados por motivo interno: chave revogada, chave expirada, organização não habilitada, escopo insuficiente, chave inválida e outro motivo. Chave inexistente não entra (não tem organização). O motivo aparece só aqui; o cliente v1 recebe `401`/`403` genérico |
| Escritas recentes | 7 dias | Escritas via chave agrupadas por escopo (`leads:write`, `deals:write`, outro escopo) |
| Ciclo recente | 7 dias | Chaves criadas e revogadas no período |
| Por escopo | — | Chaves utilizáveis **de quantas chaves a organização tem no total** (total já exposto em `legacySummary.total`, mesma listagem isolada por organização; nenhum campo novo) e, por escopo concedível, quantas utilizáveis o possuem. Chave com dois escopos conta nos dois, então a soma pode passar do total de utilizáveis. `webhooks:manage` (reservado) fica fora da contagem. A linha seguinte mostra a criação da chave utilizável mais antiga (`oldestUsableCreatedAt`, sem nome nem id), com a idade em dias calculada a partir do carimbo da fotografia; sem utilizável datada, a linha some. É só informação — sem alerta nem rotação automática |

Resumos de atividade (negações, escritas, ciclo) só aparecem quando há
movimento na janela; os demais avisos só aparecem com contagem maior que
zero, exceto a linha de utilizáveis, que declara o zero.

### Copiar ou baixar o resumo

Ao lado de **Atualizar**, **Copiar resumo** e **Baixar resumo .txt**
(`resumo-chaves-api-AAAA-MM-DD.txt`) produzem o **mesmo texto puro** da
fotografia exibida, gerado localmente no navegador: instante de geração,
estado das três travas, escopos concedíveis e reservados do catálogo,
utilizáveis no formato “X de Y” — X utilizáveis de Y chaves no total da
organização (com quebra por escopo) — e a criação da utilizável mais
antiga, legadas inertes, revogadas também no formato “X de Y” sobre o
mesmo total, expiração, sem uso, negações por motivo,
escritas por escopo e ciclo — só contagens, catálogo e datas, inclusive
os zeros. **Nunca** entram nome, id, segredo, hash ou qualquer dado
pessoal, então o texto pode ser colado em chamado ou ata. Sem status
carregado os dois botões não aparecem — não há fotografia para copiar.
Copiar mostra “Resumo copiado” por alguns segundos; se a área de
transferência estiver indisponível, a tela mostra o erro em vez de
simular sucesso. Atualizar o painel troca a fotografia e limpa esse
feedback. O resultado também é anunciado para leitor de tela na mesma
região de anúncio dos filtros, sem duplicar os textos visíveis:
“Resumo do painel copiado.” ou “Não foi possível copiar o resumo do
painel. Copie manualmente.” — sem o texto nem as contagens copiadas no
anúncio. Repetir a cópia reanuncia. **Baixar resumo .txt** também
anuncia na mesma região: “Resumo do painel baixado em arquivo .txt com
N chave(s) no total.” — só o total já exibido no painel, sem o texto
baixado; sem total válido, a contagem é omitida em vez de inventada.
Repetir o download reanuncia.

### Atalhos para a auditoria

Os resumos de negações, escritas e ciclo têm atalhos — **Ver negações na
auditoria**, **Ver escritas na auditoria**, **Ver criações** e **Ver
revogações** (estes dois só quando a contagem do tipo é maior que zero).
O atalho aplica o filtro de ação correspondente na seção **Auditoria
recente**, limpa o filtro de chave, reinicia a paginação e leva o foco
até a seção. Se o filtro já estiver aplicado, o botão some e a tela
declara que já está filtrado, sem refazer a consulta. Para quem usa
leitor de tela, o atalho também anuncia o filtro aplicado na mesma
região de anúncio dos filtros da lista, com a contagem da página
carregada: “Filtro aplicado na auditoria: Ação: <rótulo da ação>.
N evento(s) carregado(s).” — por exemplo, “Filtro aplicado na
auditoria: Ação: Acesso negado. 0 evento(s) carregado(s).”

### Atalhos para a lista de chaves

Os avisos e linhas de resumo também têm atalhos para a lista — **Ver
ativas** (as utilizáveis: não revogadas, não expiradas e não legadas
inertes), **Ver revogadas**, **Ver legadas inertes**, **Ver expirando**,
**Ver expiradas** e **Ver sem uso recente** — cada um só quando a
contagem correspondente é maior que zero (expirando e expiradas podem
aparecer lado a lado). O
atalho aplica o filtro **Estado** correspondente na seção **Chaves
existentes**, **preservando busca, escopo e ordenação vigentes**, e leva
rolagem e foco até a lista (sem roubar o foco se ele já estiver dentro da
seção). Se aquele Estado já estiver filtrado — pelo atalho ou
manualmente — o botão some e o aviso declara, por exemplo, “Revogadas já
filtradas na lista abaixo.”, sem reaplicar nada; trocar o Estado restaura
o botão. São só atalhos de navegação local: não ativam as travas, não
disparam notificação e não revogam chave alguma. Para quem usa leitor
de tela, o atalho também anuncia o resultado na mesma região de anúncio
dos filtros: “Filtro aplicado na lista: Estado: <rótulo>. N de M
chaves.”, com a contagem já considerando busca e escopo vigentes;
limpar e reaplicar o mesmo atalho reanuncia.

### Lista de chaves: busca, filtros e ordenação

A lista carregada é a completa da organização; busca, filtros e
ordenação são locais e combináveis entre si, com contagem “N de M
chaves”. Ao lado dela, “N filtro ativo” / “N filtros ativos” conta
quantos dos quatro campos estão fora do padrão — busca com texto
(só espaços não conta), Estado diferente de Todas, Escopo diferente
de Todos os escopos e Ordenar por diferente de Padrão do servidor;
com os quatro no padrão o texto some. É uma contagem de campos, não
de chaves: não confundir com o “N de M chaves”, que conta quantas
chaves estão visíveis de quantas foram carregadas. Junto à contagem,
chips removíveis mostram um item por campo fora do padrão —
**Busca: <texto>**, **Estado: <rótulo>**, **Escopo: <escopo>** e
**Ordenação: <rótulo>**; o botão **×** de cada chip volta só aquele
campo ao padrão e preserva os demais, e com os quatro no padrão os
chips somem. Remover um chip equivale aos botões parciais abaixo;
**Limpar todos os filtros** continua sendo o reset geral dos quatro
de uma vez. Ao remover um chip, o foco não se perde: vai para o
próximo chip da lista; removendo o último chip mas restando outro
filtro ativo, vai para **Limpar todos os filtros**; removendo o único
chip restante, vai para o campo **Buscar chave**. Vale igual para
teclado e mouse. Para quem usa leitor de tela, a remoção também é
anunciada sem mover o foco: “Filtro removido: <rótulo do chip>.
Filtros restantes: N.” — ou “nenhum” ao remover o último. O anúncio
é só para o leitor de tela e não repete a contagem visível de filtros
ativos. **Limpar todos os filtros** usa a mesma região de anúncio:
“Todos os filtros foram removidos. Filtros restantes: nenhum.” —
repetir o reset reanuncia. Como o próprio botão some após o reset, o
foco vai para o campo **Buscar chave**, sem cair no corpo da página.
Os botões parciais **Limpar estado**, **Limpar escopo** e **Limpar
ordenação** anunciam na mesma região, no formato do chip — “Filtro
removido: <rótulo do chip>. Filtros restantes: N.” (ou “nenhum”) — e,
como cada botão some ao limpar, o foco vai para o controle limpo:
**Estado**, **Escopo** ou **Ordenar por**, respectivamente. **Limpar
busca** anuncia “Busca, estado e escopo voltaram ao padrão. Filtros
restantes: N.” (ou “nenhum”, quando não resta filtro — a ordenação
vigente é mantida e conta como restante se estiver fora do padrão) e
o foco vai para o campo **Buscar chave**. Em todos os casos o foco
nunca cai no corpo da página. Os controles diretos também anunciam na
mesma região, só com o rótulo aplicado e a contagem vigente: trocar
**Estado** anuncia “Filtro aplicado na lista: Estado: <rótulo>. N de M
chaves.” e trocar **Escopo**, “Filtro aplicado na lista: Escopo:
<escopo>. N de M chaves.” (ou “todos os escopos”), com N já
considerando busca, estado e escopo vigentes; trocar **Ordenar por**
anuncia “Ordenação aplicada na lista: <rótulo>. N de M chaves.” e
repetir o ciclo reanuncia. Digitar em **Buscar chave** não anuncia a
cada tecla: após 600 ms sem nova digitação, anuncia só o resultado
assentado — “Busca aplicada na lista: N de M chaves.”, ou “Busca limpa
na lista: N de M chaves.” quando o campo fica vazio (vale também para
**Esc** no campo). O termo digitado nunca entra no anúncio — pode ser
um segredo colado por engano. Se outra ação de filtro acontecer antes
desses 600 ms (estado, escopo, ordenação, atalho, chip ou botões de
limpar), o anúncio de busca pendente é cancelado para não sobrescrever
o anúncio vigente com um resultado velho. A região de anúncio é o canal
único do resultado para leitor de tela: as contagens visíveis “N de M
chaves” e “N filtro(s) ativo(s)” não são anunciadas em duplicidade.

- **Buscar chave**: por nome ou escopo, sem distinguir acento nem caixa;
  o trecho correspondente aparece destacado no nome e nos escopos. Com o
  foco dentro do painel, **Ctrl/Cmd+Shift+K** leva o foco ao campo e
  seleciona o termo (o Ctrl/Cmd+K puro continua da paleta de comandos
  global, sem interferência); **Esc** no campo limpa a busca mantendo o
  foco.
- **Estado**: Todas, Ativas (= utilizáveis), Revogadas, Expiradas,
  Legadas inertes, Expirando em 30 dias e Sem uso recente. Expirando
  também conta como ativa; legada inerte não conta como ativa.
- **Escopo**: Todos os escopos + os seis concedíveis; o reservado
  `webhooks:manage` aparece desabilitado. O filtro é pelo escopo exato
  gravado na chave — legada sem escopo não aparece em filtro específico
  e chave mista só aparece se carrega o escopo exato.
- **Ordenar por**: Padrão do servidor, Nome A–Z, Criação mais recente,
  Expiração mais próxima e Último uso mais recente; sem data vai por
  último.
- **Limpar estado** (só aparece com Estado diferente de Todas) volta o
  Estado a Todas preservando busca, escopo e ordenação vigentes.
- **Limpar escopo** (só aparece com Escopo diferente de Todos os
  escopos) volta o Escopo ao padrão preservando busca, estado e
  ordenação vigentes.
- **Limpar ordenação** (só aparece com Ordenar por diferente de Padrão
  do servidor) volta a ordenação ao padrão do servidor preservando
  busca, estado e escopo vigentes.
- **Limpar busca** (só aparece com busca, estado ou escopo fora do
  padrão) restaura busca, estado e escopo de uma vez, mantendo a
  ordenação vigente.
- **Limpar todos os filtros** (só aparece com qualquer um dos quatro
  fora do padrão — inclusive só a ordenação alterada) é o reset geral:
  busca, estado, escopo e ordenação voltam ao padrão de uma vez. Os
  botões parciais acima limpam um campo por vez, preservando os demais;
  **Limpar busca** limpa três e mantém a ordenação.

Cada chave mostra nome, escopos, badges (legada inerte, revogada,
expiração), escopos inválidos quando houver, datas de criação, expiração
e último uso, e o ID abreviado. **Copiar ID** copia o identificador da
chave — não é o segredo e pode ser compartilhado para suporte. O
resultado é anunciado para leitor de tela na mesma região de anúncio dos
filtros: “ID da chave <nome exibido> copiado.” ou “Não foi possível
copiar o ID da chave <nome exibido>. Copie manualmente.” O anúncio nunca
carrega o ID, hash ou segredo — só o nome já visível na lista; repetir a
cópia reanuncia. O segredo
`bhk_…` é outra coisa: aparece uma única vez na criação, com botão
**Copiar**, e depois disso não é recuperável (só o hash fica no
servidor). Copiar a chave recém-criada também é anunciado para leitor
de tela na mesma região de anúncio dos filtros, sem duplicar os textos
visíveis: no sucesso, “Chave recém-criada copiada. Guarde-a agora; ela
não será mostrada novamente.”; se a área de transferência estiver
indisponível ou negar a cópia, “Não foi possível copiar a chave
recém-criada. Copie manualmente agora.”, sem sucesso simulado — o aviso
com a chave permanece visível para cópia manual. O anúncio nunca
carrega a chave bruta nem o id; o segredo segue apenas no aviso visível
e na área de transferência. Repetir a cópia reanuncia. Fechar o aviso
da chave recém-criada também é anunciado na mesma região — “Aviso da
chave recém-criada fechado. A chave não será mostrada novamente.” —
sem carregar a chave bruta, o id ou o hash; fechar apaga a chave bruta
da memória do painel. O botão **Fechar** tem rótulo acessível
específico (“Fechar aviso da chave recém-criada”) e, como o aviso sai
da tela, o foco volta ao campo **Nome** de **Nova chave**, nunca ao
corpo da página. Criar outra chave e fechar o aviso de novo reanuncia.
Revogar pede confirmação e é imediato. O botão **Criar chave** continua
clicável com o formulário inválido (só desabilita durante a criação),
para explicar o
que falta: tentar criar sem nome, sem escopo ou com expiração fora do
intervalo não chama a API e anuncia todos os problemas de uma vez na
mesma região de anúncio dos filtros — “Não foi possível criar a chave.
Informe um nome para a chave. Selecione pelo menos um escopo.” e/ou “A
expiração deve ser um número inteiro de dias entre 1 e 3650, ou ficar
vazia.” — sem o valor digitado nem segredo. O erro também aparece junto
a cada campo (ligado por `aria-describedby`, com `aria-invalid` em nome
e expiração) e o foco vai ao primeiro campo inválido na ordem visual —
**Nome**, depois **Expira em (dias, opcional)**, depois o primeiro
escopo concedível — nunca ao corpo da página. Corrigir um campo limpa
só o erro dele; repetir a tentativa reanuncia. Para quem usa leitor
de tela, criar e revogar também são anunciados na mesma região de
anúncio dos filtros, sem duplicar os textos visíveis: no sucesso,
“Chave <nome exibido> criada. A chave bruta é exibida uma única vez;
copie e guarde agora.” ou “Chave <nome exibido> revogada.”; na falha,
“Não foi possível criar a chave <nome exibido>: <mensagem>” ou “Não foi
possível revogar a chave <nome exibido>: <mensagem>”, sem sucesso
simulado. O anúncio nunca carrega a chave bruta, o id ou o hash — só o
nome já exibido; a chave bruta continua apenas no aviso visível da
criação. Repetir a ação reanuncia. Cancelar a confirmação de revogação
também é anunciado na mesma região — “Revogação da chave <nome
exibido> cancelada. A chave não foi revogada.” — sem chamar a API de
revogação e sem carregar chave bruta, id ou hash; o botão **Cancelar**
tem rótulo acessível específico (“Cancelar revogação da chave <nome
exibido>”), distinguível quando há várias chaves, e o foco volta ao
botão **Revogar** da mesma chave, nunca ao corpo da página. Repetir o
cancelamento reanuncia.

### Auditoria recente

Seção com os eventos de emissão, revogação, negações e escritas via
chave da organização, do mais recente para o mais antigo. Filtros
combináveis por **Ação** (Chave criada, Chave revogada, Acesso negado,
Escrita via chave) e por **Chave** (inclui revogadas, marcadas);
filtrar reinicia a paginação, **Carregar mais** continua no filtro
vigente e **Limpar filtros** volta ao padrão. O motivo interno da
negação é visível só aqui, para o ADMIN da organização. Para quem usa
leitor de tela, aplicar ou limpar filtros é anunciado na mesma região
de anúncio dos filtros da lista, sem duplicar os textos visíveis:
“Filtro aplicado na auditoria: Ação: <rótulo>. N evento(s)
carregado(s).”, “Filtro aplicado na auditoria: chave selecionada.
N evento(s) carregado(s).” ou, combinados, “Filtro aplicado na
auditoria: Ação: <rótulo>; chave selecionada. N evento(s)
carregado(s).”; limpar anuncia “Filtros da auditoria removidos.
N evento(s) carregado(s).” e o foco vai ao filtro **Ação**, pois o
botão some — nunca ao corpo da página. O anúncio nunca carrega nome
ou id da chave, ator, rota ou conteúdo dos eventos — só o rótulo da
ação, “chave selecionada” e a contagem carregada. Em trocas rápidas,
só o anúncio do filtro mais recente vale; reaplicar reanuncia. Se a
consulta falhar, não há anúncio de contagem nem sucesso simulado: o
aviso visível de erro comunica a falha, sem duplicar o canal.
**Carregar mais** também é anunciado na mesma região, só com o total
carregado: “Mais eventos de auditoria carregados. N evento(s)
carregado(s) no total.” Na última página, o anúncio acrescenta “Não
há mais eventos para o filtro vigente.” e, como o botão some, o foco
vai ao título **Auditoria recente** — nunca ao corpo da página. Se a
página vier vazia, anuncia “Nenhum evento adicional de auditoria
carregado. N evento(s) carregado(s) no total.”, sem inventar
contagem. O anúncio nunca carrega nome ou id da chave, ator, rota ou
conteúdo dos eventos. Repetir reanuncia. Se a consulta falhar, não há
anúncio de contagem nem sucesso simulado: o aviso visível de erro
comunica a falha e os eventos já carregados são preservados, sem
duplicar o canal.

### Exports CSV (locais, sem segredo)

Dois botões geram CSV no navegador (`;`, UTF-8 com BOM, proteção contra
fórmula em planilha), sem segredo nem hash:

- **Exportar lista CSV** (`chaves-api-AAAA-MM-DD.csv`): só as chaves
  **visíveis** com busca/filtros/ordenação vigentes — não é o cadastro
  completo do servidor. Colunas: `id;nome;escopos;estado;criada_iso;
  expira_iso;ultimo_uso_iso;revogada_iso`, com estado derivado
  (`revogada`, `legada_inerte`, `expirada`, `expirando`,
  `sem_uso_recente` ou `ativa`, nessa precedência).
- **Exportar auditoria CSV** (`auditoria-chaves-api-AAAA-MM-DD.csv`):
  só os eventos **carregados na tela**, com o filtro vigente — não é o
  histórico completo do servidor; carregue mais para incluir mais.
  Colunas: `data_iso;acao;chave_id;chave_nome;motivo;escopo;rota;status`.

Ambos ficam desabilitados quando não há linhas para exportar. Para
quem usa leitor de tela, cada exportação é anunciada na mesma região de
anúncio dos filtros, só com a contagem exportada: “CSV da lista
exportado com N chave(s) visível(is).” ou “CSV da auditoria exportado
com N evento(s) carregado(s).” — sem nome, id, segredo, ator, rota ou
qualquer conteúdo do CSV no anúncio. Repetir a exportação reanuncia.

### Checklist de revisão periódica do ADMIN

Roteiro manual para a revisão recorrente das chaves da organização. É
só um roteiro de leitura e decisão humana: o painel não agenda a
revisão, não envia notificação nem alerta, não ativa as travas e não
revoga, rotaciona ou expira chave alguma sozinho.

1. **Atualize a fotografia**: clique em **Atualizar** e confira o
   carimbo “Resumos atualizados em …” antes de decidir — os resumos
   valem para aquele instante, sem atualização automática.
2. **Confira as três travas**: kill switch global, flag da organização
   e acesso efetivo. Se o efetivo estiver desligado, as chaves não
   acessam a v1, mesmo utilizáveis; ligar qualquer trava é decisão
   separada, fora desta tela.
3. **Legadas inertes**: se houver, use **Ver legadas inertes**,
   revogue e recrie com escopos explícitos do catálogo — a legada não
   concede acesso, mas não deve ficar esquecida no cadastro.
4. **Expiração**: **Ver expirando** (próximos 30 dias) para planejar a
   rotação com o integrador antes do vencimento; **Ver expiradas**
   para revogar o que já venceu e não foi revogado.
5. **Sem uso recente**: **Ver sem uso recente** (90 dias) e confirme
   com o dono da integração se a chave ainda é necessária; sem uso não
   prova abandono — a revogação é decisão manual, com confirmação.
6. **Utilizáveis e escopos**: confira “X de Y” e a quebra por escopo;
   escopo de escrita (`leads:write`, `deals:write`) em chave que só
   deveria ler é sinal para recriar com escopo mínimo. A idade da
   utilizável mais antiga ajuda a priorizar rotação, sem regra
   automática.
7. **Negações recentes (7 dias)**: se houver, **Ver negações na
   auditoria** e leia o motivo interno por chave — revogada/expirada
   ainda em uso pelo integrador, organização não habilitada e escopo
   insuficiente pedem correções diferentes.
8. **Escritas e ciclo (7 dias)**: **Ver escritas na auditoria** para
   conferir se as escritas batem com o esperado do integrador;
   **Ver criações**/**Ver revogações** para validar que toda emissão e
   revogação recente foi intencional.
9. **Auditoria recente**: filtre por **Ação** e **Chave** quando algo
   não fechar nos resumos; **Carregar mais** para ir além da primeira
   página do filtro vigente.
10. **Registre a revisão**: **Copiar resumo** ou **Baixar resumo .txt**
    para anexar a fotografia (só contagens, catálogo e datas, sem nome,
    id ou segredo) ao chamado/ata; **Exportar lista CSV** e
    **Exportar auditoria CSV** só quando precisar do detalhe visível/
    carregado, lembrando que são recortes locais, não o cadastro nem o
    histórico completos do servidor.
