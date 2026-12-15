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

## Pré-condição da ativação: inventário de chaves (lote próprio)

A ativação do acesso por API key é um **lote próprio**, decidido pelo
responsável do produto — este guia, o código e os testes não ligam nenhuma
trava. Antes de ligar, a pré-condição registrada no parecer G4 (ressalvas R1 e
R2) é:

1. **Inventário das chaves existentes** (somente leitura). Chaves criadas antes
   do catálogo de escopos (A3) podem ter escopos vazios, curinga ou
   desconhecidos; elas ficam inertes, mas o inventário mostra quantas existem,
   por organização e por escopo, e quantas utilizáveis já carregam escopo de
   escrita (`leads:write`/`deals:write`) e passariam a escrever ao ativar.
   - Por organização, o ADMIN já vê o resumo em
     `GET /api/api-keys/activation-status` (somente leitura).
   - Para o inventário de **todas** as organizações antes do lote de ativação,
     exporte só metadados (sem `keyHash` e sem `name`) com uma consulta
     somente leitura e rode o CLI offline, que não conecta em banco nem em rede
     e recusa entrada com campo de segredo:

     ```sql
     SELECT "id", "organizationId", "scopes", "expiresAt", "revokedAt"
     FROM "APIKey";
     ```

     ```bash
     npx tsx scripts/api-keys/inventory.ts caminho/para/metadados.json
     ```

     O arquivo `scripts/api-keys/inventory.sample.json` é 100% sintético e
     serve de exemplo de formato. Rodar sobre dado real é decisão do
     responsável; a saída traz só contagens (sem ids, nomes ou segredos).
   - Chaves legadas inertes: revogar e recriar com escopos explícitos (não há
     migração automática).
2. **Prova de rate limit e auditoria por chave no CI** antes de liberar escrita
   em qualquer escopo: os testes de
   `src/features/api-keys/__tests__/apiKeyV1.unit.test.ts` (blocos
   "R2 — …") rodam no passo *Run Unit Tests* do CI existente e provam teto por
   chave (leitura e escrita), janela, isolamento entre chaves, auditoria
   `API_KEY_ACCESS_DENIED`/`API_KEY_WRITE` por chave sem segredo e escrita
   negada com as travas nos padrões desligados.
3. **Só então** o lote de ativação liga, por organização, as duas travas
   descritas acima.

## Terceira trava: escrita (desligada por padrão)

Além das duas travas de acesso acima, a **escrita** em `/api/v1`
(`POST`/`PUT` com `leads:write` ou `deals:write`) exige uma terceira trava,
também desligada por padrão:

3. **Kill switch global de escrita do operador** — variável de ambiente
   `API_KEY_WRITE_ENABLED=true` no servidor.

Com a escrita desligada, as rotas de escrita respondem `403` no mesmo
envelope de erro das demais negações, sem efeito, e a negação de chave
identificável fica na auditoria como `API_KEY_ACCESS_DENIED` (motivo interno
`write_not_enabled`). A **leitura não consulta** esta trava: com as duas
travas de acesso ligadas e a de escrita desligada, a leitura funciona e a
escrita continua negada. Ligar as duas travas de acesso não libera escrita.

Ligar `API_KEY_WRITE_ENABLED` é **decisão separada** do responsável pelo
produto, depois do inventário de chaves (abaixo) e da prova de rate limit e
auditoria por chave no CI.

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
atualização automática. Nenhum aviso do painel dispara notificação ou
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
feedback.

### Atalhos para a auditoria

Os resumos de negações, escritas e ciclo têm atalhos — **Ver negações na
auditoria**, **Ver escritas na auditoria**, **Ver criações** e **Ver
revogações** (estes dois só quando a contagem do tipo é maior que zero).
O atalho aplica o filtro de ação correspondente na seção **Auditoria
recente**, limpa o filtro de chave, reinicia a paginação e leva o foco
até a seção. Se o filtro já estiver aplicado, o botão some e a tela
declara que já está filtrado, sem refazer a consulta.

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
disparam notificação e não revogam chave alguma.

### Lista de chaves: busca, filtros e ordenação

A lista carregada é a completa da organização; busca, filtros e
ordenação são locais e combináveis entre si, com contagem “N de M
chaves”:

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
- **Limpar busca** restaura busca, estado e escopo.

Cada chave mostra nome, escopos, badges (legada inerte, revogada,
expiração), escopos inválidos quando houver, datas de criação, expiração
e último uso, e o ID abreviado. **Copiar ID** copia o identificador da
chave — não é o segredo e pode ser compartilhado para suporte. O segredo
`bhk_…` é outra coisa: aparece uma única vez na criação, com botão
**Copiar**, e depois disso não é recuperável (só o hash fica no
servidor). Revogar pede confirmação e é imediato.

### Auditoria recente

Seção com os eventos de emissão, revogação, negações e escritas via
chave da organização, do mais recente para o mais antigo. Filtros
combináveis por **Ação** (Chave criada, Chave revogada, Acesso negado,
Escrita via chave) e por **Chave** (inclui revogadas, marcadas);
filtrar reinicia a paginação, **Carregar mais** continua no filtro
vigente e **Limpar filtros** volta ao padrão. O motivo interno da
negação é visível só aqui, para o ADMIN da organização.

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

Ambos ficam desabilitados quando não há linhas para exportar.
