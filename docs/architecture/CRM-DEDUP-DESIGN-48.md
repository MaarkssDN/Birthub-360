# Desenho — Deduplicação CRM segura (Agente 48 Jade)

- Demanda: DEMANDAS-DESENHADAS item 8 — regras de duplicidade
  lead/contato/empresa, mesclagem segura com prévia/reversão, testes
  sintéticos propostos. Fora de escopo: mesclar dado real.
- Base conferida: `main` em `a3ae7131` (clone isolado
  `blueprint-dedup-jade`, branch `agente/48-dedup-crm`, lock do 48).
- Revisão pedida: Cadu 41 (leads/contatos/contas). Gate de código, se a
  implementação for despachada: G4 Silas 09 + CI verde no head exato
  (regra 007). Este documento é desenho; nenhum código foi alterado e
  nenhum gate de código foi executado nesta frente.

## 1. Estado atual (conferido no código)

| Entidade | Detecção hoje | Prévia | Merge | Reversão |
|---|---|---|---|---|
| Lead | Mesmo `contactId` no tenant (`LeadDeduplicationService.ts:71`) | Sim, grupos + sobrevivente por maior `amount` (`:227`, `:254`) | Sim, **todos os grupos de uma vez**, reatribui ~22 relações e soft-deleta (`:97`–`:200`) | Não |
| Empresa | CNPJ igual (só `trim`, `:161`) ou `tradeName` exato com CNPJ nulo nas duas (`:164`) em `CompanyDeduplicationService.ts` | Sim (`:201`) | Sim, **todos os grupos**, sobrevivente = enriquecida/mais antiga; apaga (hard delete) a cadeia Account Intelligence da duplicada (`:49`, `:84`) | Não |
| Contato | Worker semanal agrupa por `emailIndex`/`phoneIndex` e **só loga** (`deduplication.worker.ts:53`, `:63`, `:74`); detecção pontuada + planejador puro existem sem caller (`dedup.service.ts:209`, `:374`) | Não | Não | Não |

Rotas existentes: `GET /api/leads/dedup/preview`,
`POST /api/leads/dedup/merge`, idem `/api/companies/dedup/*`
(`src/bootstrap/routes.ts:106`, `:111`), restritas a ADMIN/GESTOR, com
painéis em Configurações. Não há rota de contato.

### Lacunas que este desenho fecha

1. **Merge em lote sem seleção**: preview mostra, mas o merge executa
   todos os grupos encontrados na hora da chamada — sem escolher grupo,
   sem trocar o sobrevivente, sem rejeitar falso positivo.
2. **Prévia não vinculada à execução (TOCTOU)**: entre preview e merge a
   base pode mudar; o merge recalcula os grupos e pode mesclar algo que
   o usuário nunca viu.
3. **Sem reversão**: soft-delete + reatribuição de relações não tem
   journal; desfazer hoje é manual e incompleto. Na empresa, a cadeia
   Account Intelligence é hard-deletada — irreversível por desenho.
4. **Falso positivo estrutural no Lead**: mesmo `contactId` não é
   duplicata — um contato pode ter vários negócios legítimos (funis,
   pipelines e valores distintos; `Lead.funnel/pipelineId/amount` em
   `prisma/schema.prisma:576`). A regra atual mesclaria negócios reais
   distintos mantendo só o de maior valor.
5. **Falso positivo na Empresa**: `tradeName` exato com CNPJ nulo casa
   filiais/homônimas; e CNPJ legado formatado (`12.345.678/0001-99` ×
   dígitos puros) não casa porque a chave é só `trim` — a constraint
   `@@unique([organizationId, cnpj])` (`schema.prisma:303`) só impede
   duplicata nova normalizada.
6. **Contato sem executor**: `detectScoredDuplicates`/`planContactMerge`
   (score, razões, conflito auditado, bloqueio cross-tenant) não têm
   caller em `src/`; o worker não varre `whatsappIndex` e `phoneIndex`
   é índice do telefone **como armazenado**, sem normalização E.164 —
   `(16) 99999-0000` e `+5516999990000` não casam.
7. **Campos do duplicado se perdem**: lead/empresa mantêm os campos do
   sobrevivente; valor que só existia no duplicado (ex.: `nextAction`,
   `website`, `tags`) some sem registro de conflito. O planejador de
   contato já resolve isso no papel (resgate + conflito auditado), mas
   não é usado.
8. **Vínculos externos**: `bitrixCompanyId`/`bitrixContactId` sem unique
   (`schema.prisma:289`, `:548`) são justamente uma fonte real de
   duplicata (cada Negócio importado cria Company/Contact novos) e hoje
   não entram em nenhuma regra; após um merge, qual ID externo sobrevive
   não está definido. Lead já tem unique por `bitrixLeadId`/
   `bitrixDealId` no tenant (`:723`–`:724`).
9. **Consentimento/opt-out**: `OptOutRecord`/`CallSuppression` são
   reatribuídos no merge de lead, mas não há regra declarada de que o
   estado mais restritivo vence — risco de "ressuscitar" contato que
   pediu opt-out ao mesclar com um registro limpo.

## 2. Princípios

- **Tenant sempre**: toda regra, plano e journal escopados por
  `organizationId`, sob RLS (`requestContext` com tenant), nunca
  cross-tenant — mesmo e-mail em tenants distintos são clientes
  distintos.
- **Nenhum merge automático nesta fase**: detecção gera candidato;
  merge exige confirmação humana por grupo (ADMIN/GESTOR). Score alto
  ordena a fila, não executa.
- **Chave forte × sinal fraco**: chave forte (identificador externo,
  documento normalizado, índice cego de e-mail) pode propor grupo
  "pronto para confirmar"; sinal fraco (nome fonético/fuzzy,
  `tradeName`, mesmo contato) só propõe "revisar" e nunca pré-seleciona.
- **Sem perda silenciosa**: campo resgatado, conflito registrado,
  relação movida listada no journal. O que não puder ser revertido não
  pode ser executado sem aviso explícito na prévia.
- **PII**: prévia exibe valores mascarados; comparação usa índices cegos
  existentes (`emailIndex`, `phoneIndex`, `whatsappIndex`) e, onde
  faltar normalização, índice novo — nunca varredura de texto puro nem
  log com PII.
- **O mais restritivo vence**: opt-out, supressão e consentimento LGPD
  do duplicado prevalecem sobre o sobrevivente limpo.

## 3. Regras de duplicidade propostas

Confiança: **A** = chave forte, grupo pronto p/ confirmação;
**B** = provável, exige olhar os dois registros; **C** = sinal fraco,
só revisão, nunca pré-selecionado.

### 3.1 Contato (`Contact`, `schema.prisma:468`)

| Regra | Confiança | Observação |
|---|---|---|
| Mesmo `bitrixContactId` no tenant | A | Fonte real da duplicata de importação |
| Mesmo `emailIndex` | A | Índice cego já normaliza trim+lowercase |
| Mesmo telefone/whatsapp normalizado E.164 | A− | Exige índice cego novo sobre E.164 (hoje `phoneIndex` é formato cru); telefone compartilhado (recepção/família) pede confirmação visual |
| Mesmo nome normalizado + mesma empresa | B | Homônimos na mesma empresa existem |
| Nome fonético igual / fuzzy ≥ 0,92 (já implementado em `dedup.service.ts`) | C | Só ordena revisão |
| Documento (CPF) | — | `Contact` não tem campo de documento hoje; regra do planejador puro fica dormente até existir campo — não inventar coleta de CPF só p/ dedup (LGPD/minimização, decisão Íris 07) |

Contatos de empresas diferentes com mesmo e-mail/telefone: grupo B com
aviso — pode ser a mesma pessoa que trocou de empresa; mesclar move o
histórico entre contas, decisão do usuário na prévia (sobrevivente
define a empresa resultante).

### 3.2 Empresa (`Company`, `schema.prisma:195`)

| Regra | Confiança | Observação |
|---|---|---|
| Mesmo CNPJ normalizado (dígitos puros) | A | Corrigir a chave atual (`trim` → dígitos) p/ casar legado formatado |
| Mesmo `bitrixCompanyId` no tenant | A | Idem contato |
| Mesmo domínio de `website`/e-mails + nome parecido | B | Domínio genérico (gmail etc.) excluído |
| `tradeName` exato, CNPJ nulo nas duas (regra atual) | B− | Rebaixar de merge direto p/ revisão: filial/homônima |
| Nome fuzzy (trigram já existe: `Company_tradeName_trgm_idx`) | C | Só revisão |

### 3.3 Lead/Negócio (`Lead`, `schema.prisma:576`)

Mesmo contato **deixa de ser regra de duplicata** e vira contexto.
Duplicata de lead exige contato/empresa iguais **e** pelo menos um de:

| Regra | Confiança | Observação |
|---|---|---|
| Mesmo `bitrixLeadId`/`bitrixDealId` | A | Já há unique no tenant; grupo aqui indica legado anterior à constraint |
| Mesmo contato + mesmo funil/pipeline + título normalizado igual + `amount` igual + criação em janela curta (ex.: 7 dias) | B | Assinatura típica de importação repetida |
| Mesmo contato + mesmo funil + etapa inicial + sem atividade em um dos dois | C | Candidato a revisão, não a merge |
| Mesmo contato, funis/pipelines/valores distintos | — | **Não é duplicata**; fora da fila |

## 4. Sobrevivente e mesclagem de campos

Sobrevivente **sugerido** por score determinístico e explicável na
prévia (usuário pode trocar): vínculo externo presente > completude de
campos > nº de relações/histórico > atividade recente > enriquecido
(empresa) > mais antigo. Empate final por `createdAt` + `id`
(determinístico — hoje `amount desc` sem desempate é instável).

Campos, por tipo (generaliza `planContactMerge` p/ as três entidades):

- Escalar vazio no sobrevivente → resgata do duplicado.
- Ambos preenchidos e divergentes → conflito listado na prévia;
  padrão mantém sobrevivente, usuário pode escolher o outro valor
  campo a campo.
- Arrays (`tags`, `phones`, `emails`, `technologies`…) → união
  normalizada, sem duplicar.
- `customFields`/`qualification` (JSON) → merge por chave, conflito
  por chave divergente.
- `amount` nunca soma; `status`/etapa: o mais avançado vence, com
  conflito registrado se um está fechado (ganho/perdido) e outro aberto
  — esse caso exige escolha explícita, sem padrão silencioso.
- Opt-out/supressão/consentimento: mais restritivo vence sempre,
  sem opção de afrouxar na tela de merge.
- IDs externos: sobrevivente mantém o seu; o do duplicado fica
  registrado no journal e como alias consultável (p/ sync não recriar
  o registro na próxima importação — coordenar com Vega 53/Rita 54).

## 5. Prévia vinculada, execução por grupo e reversão

### 5.1 Plano persistido

`POST /api/crm/dedup/preview` (unifica lead/contato/empresa; rotas
atuais viram fachada ou são aposentadas com Zara 21/Hugo 22) cria um
**plano** com validade curta (ex.: 30 min):

- grupos candidatos com regra, confiança, score, sobrevivente sugerido,
  conflitos de campo, contagem de relações que se moveriam e avisos
  (opt-out, fechado×aberto, empresas distintas, hard delete evitado);
- `planHash` sobre (tenant, grupos, ids, `updatedAt` de cada registro)
  — executar exige o hash; se algo mudou, o grupo volta p/ prévia
  (fecha o TOCTOU);
- decisão por grupo: confirmar / trocar sobrevivente / ignorar
  (falso positivo) / deixar p/ depois.

### 5.2 Journal e reversão

Modelos novos propostos (schema: Pietro 11, migração: Vera 12, RLS:
Nilo 13):

- `DedupPlan` — tenant, ator, hash, expiração, status.
- `DedupMergeJournal` — por grupo executado: entidade, sobrevivente,
  duplicados, snapshot dos campos antes/depois, lista de relações
  movidas **com os ids** (não "tudo que aponta p/ sobrevivente"),
  IDs externos absorvidos, ator, `idempotencyKey`, status
  (`EXECUTED`/`REVERTED`/`REVERT_CONFLICT`), janela de reversão.
- `DedupIgnore` — par/grupo marcado falso positivo, com motivo e
  fingerprint das chaves; reabre se a chave forte mudar.

Execução por grupo confirmado, idempotente (`idempotencyKey` por
plano+grupo; repetir devolve o resultado gravado), com lock por
tenant+entidade+grupo p/ dois gestores não mesclarem o mesmo grupo.
Falha no meio: journal marca o passo; reexecutar retoma sem duplicar
(reatribuições já são idempotentes por natureza). Nota de implementação
já conhecida: o client Prisma estendido abre transação por chamada
(ver doc de `LeadDeduplicationService`); o executor precisa provar, com
teste de integração sob RLS real, atomicidade ou retomada segura —
não presumir `$transaction` externo.

Reversão (`POST /api/crm/dedup/journal/:id/revert`, ADMIN/GESTOR,
dentro da janela — proposta: 30 dias, decisão Ravi/Marks):

1. restaura o duplicado (limpa soft-delete);
2. move de volta **só as relações listadas no journal**;
3. restaura campos do sobrevivente ao snapshot **se** não mudaram
   depois do merge; se mudaram, para e pede escolha
   (`REVERT_CONFLICT`) — nunca sobrescreve trabalho novo;
4. reativa alias externo e registra compensação p/ sync Bitrix;
5. Account Intelligence da empresa: **não hard-deletar mais** antes do
   fim da janela — ou snapshot no journal, ou manter as linhas
   marcadas até expirar e só então limpar/regenerar.

### 5.3 Falso positivo

"Ignorar" grava `DedupIgnore` e o grupo sai da fila; sem isso, toda
varredura semanal repropõe o mesmo par e o usuário aprende a clicar
sem ler — o pior estado p/ uma tela destrutiva.

### 5.4 Worker

A varredura semanal (`deduplication.worker.ts`) passa a gerar/atualizar
a fila de candidatos (contagem por confiança p/ BI da Malu 49) em vez
de só logar; nunca executa merge. Fuzzy em escala: trigram já indexado
em `Contact.name`/`Company.tradeName`; varredura completa é lote
paginado por tenant, sem carregar a base inteira em memória (hoje
`findGroups` de empresa carrega todas as empresas do tenant).

## 6. Fatias de implementação sugeridas (pós-revisão Cadu)

1. **Contato ponta a ponta**: índice E.164, preview/merge/revert de
   contato reusando `detectScoredDuplicates`/`planContactMerge`,
   journal + ignore. É a lacuna maior e valida o desenho inteiro.
2. **Plano vinculado + seleção por grupo** p/ lead/empresa (aposenta
   merge-em-lote), regra nova de lead (§3.3) e CNPJ normalizado.
3. **Reversão** lead/empresa + fim do hard delete de Account
   Intelligence dentro da janela.
4. **Fila do worker + painel unificado** em Configurações (Cadu 41/
   settings), contadores p/ qualidade de CRM.
5. **Alias externo + anti-recriação** no sync Bitrix (Vega 53/Rita 54).

Cada fatia: dados sintéticos, R$ 0, testes abaixo, G4 Silas, CI verde
no head exato p/ Tess publicar/mergear (regra 007). Produção/dado real
seguem NO-GO sem decisão do Marcelo.

## 7. Casos sintéticos propostos

Todos com tenant sintético, sem dado real. "Hoje" = comportamento
atual esperado (p/ regressão consciente).

| ID | Caso | Esperado no desenho |
|---|---|---|
| DEDUP-01 | 2 contatos, mesmo e-mail, caixas diferentes | Grupo A por `emailIndex` |
| DEDUP-02 | Telefone `(16) 99999-0000` × `+5516999990000` | Grupo A− pelo índice E.164 (hoje: não casa) |
| DEDUP-03 | Mesmo e-mail em tenants diferentes | Nenhum grupo (cross-tenant proibido) |
| DEDUP-04 | Mesmo `bitrixContactId`, e-mails diferentes | Grupo A; alias externo no journal |
| DEDUP-05 | Nomes fonéticos iguais, sem chave forte | Grupo C, não pré-selecionado |
| DEDUP-06 | Contato duplicado com opt-out só num registro | Merge mantém opt-out (mais restritivo) |
| DEDUP-07 | Campo vazio no sobrevivente, preenchido no duplicado | Valor resgatado, registrado |
| DEDUP-08 | Campo divergente nos dois | Conflito na prévia; escolha do usuário vence |
| DEDUP-09 | 2 empresas, CNPJ formatado × dígitos puros | Grupo A (hoje: não casa) |
| DEDUP-10 | 2 empresas, mesmo `tradeName`, CNPJ nulo, cidades distintas | Grupo B− p/ revisão, sem pré-seleção |
| DEDUP-11 | Empresa duplicada com Account Intelligence | Nada hard-deletado dentro da janela; reversão íntegra |
| DEDUP-12 | 2 leads mesmo contato, funis/valores distintos | **Nenhum grupo** (hoje: mesclaria) |
| DEDUP-13 | 2 leads mesmo contato/funil/título/valor, criados no mesmo dia | Grupo B |
| DEDUP-14 | Lead fechado-ganho × lead aberto do mesmo contato | Conflito de status exige escolha explícita |
| DEDUP-15 | Preview gerado, registro editado, executar com hash velho | Grupo recusado, volta p/ prévia |
| DEDUP-16 | Executar o mesmo grupo 2× (retry/duplo clique) | Segunda chamada devolve resultado gravado, sem efeito novo |
| DEDUP-17 | Dois gestores executam o mesmo grupo ao mesmo tempo | Um executa; outro recebe conflito de lock |
| DEDUP-18 | Merge executado, relação nova criada no sobrevivente, reverter | Só relações do journal voltam; a nova fica |
| DEDUP-19 | Merge executado, campo do sobrevivente editado depois, reverter | `REVERT_CONFLICT`, pede escolha, não sobrescreve |
| DEDUP-20 | Grupo marcado falso positivo; nova varredura | Não reaparece; reaparece se a chave forte mudar |
| DEDUP-21 | Falha simulada no meio da reatribuição | Journal retomável; reexecutar conclui sem duplicar |
| DEDUP-22 | Usuário SDR/VISUALIZADOR chama preview/merge/revert | 403 (só ADMIN/GESTOR) |
| DEDUP-23 | Prévia de contato com e-mail/telefone | Valores mascarados na resposta/log |
| DEDUP-24 | Reverter fora da janela | Recusado com motivo; journal permanece p/ auditoria |

## 8. Decisões pendentes (p/ Cadu 41 → Ravi 40 → Astra 00)

1. Janela de reversão (proposta 30 dias) e retenção do journal
   (contém snapshot com PII — prazo/base legal com Íris 07/Olavo 15).
2. Regra de lead §3.3: janela de criação e exigência de título/valor
   iguais estão calibradas p/ importação Bitrix real do tenant?
3. Contato em empresas distintas: permitir merge movendo histórico
   entre contas, ou só sinalizar?
4. Aposentar rotas/painéis atuais de lead/empresa na fatia 2 ou manter
   fachada compatível (contrato/OpenAPI — Zara 21)?
5. Ownership de `crm/application|routes|jobs/**` segue sem dono formal
   na matriz (gap já escalado no handoff anterior do 48); fatias 1–3
   tocam essas pastas e precisam de dono ou autorização nomeada.
