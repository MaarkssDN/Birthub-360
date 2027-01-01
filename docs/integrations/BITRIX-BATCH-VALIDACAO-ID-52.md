# Validação do filtro `>ID` na documentação oficial Bitrix24 (Agente 52, Lino)

- Data: 2026-12-13. Autorização: Marcelo (validação preparatória da fatia 1
  do desenho `BITRIX-BATCH-DESENHO-52.md`, commit `5eba7ab7`, G4 Silas
  aprovado com ressalvas). Este arquivo é **nota separada** para não alterar
  o documento já auditado; o desenho original segue intacto.
- Escopo: somente documentação oficial (`apidocs.bitrix24.com`). Nenhuma
  chamada a portal real, nenhum dado real, R$ 0.

## Veredito: VALIDADO — é o padrão recomendado oficialmente

A página oficial "How to Retrieve Large Volumes of Data"
(https://apidocs.bitrix24.com/settings/performance/huge-data.html) prescreve
exatamente o desenho do §4.1:

1. Não paginar incrementando `start = start + 50` em volumes grandes.
2. Ordenar pelo identificador numérico estável em ordem crescente.
3. Adicionar condição `>ID` (ou `>id`) ao filtro com o último ID recebido.
4. Passar `start = -1` para desligar o cálculo de `total`.
5. Repetir até a página voltar com menos de 50 itens (sem usar `next`).

Exemplo oficial no mesmo artigo: exportação de leads com
`filter: {'>id': $lastId}`, `order: {id: 'ASC'}`, `start: -1`, retomando de
`$lastId` em caso de erro — e a observação de que `crm.lead.list` devolve
itens direto em `result` com identificador `ID`. Medição oficial citada:
`crm.lead.list` sobre 2.387.743 leads levou 49,9 s com contagem de total e
0,098 s com `start = -1`.

## Por método usado na extração atual

O prefixo `>` ("greater than") no filtro está documentado na página oficial
de cada método v2 usado hoje (`extractionEntities.ts`):

| Método | Prefixo `>` no filtro | Observação oficial |
|---|---|---|
| `crm.lead.list` | sim | método citado no exemplo de grandes volumes; ID em `result[].ID` |
| `crm.deal.list` | sim | citado como exemplo de navegação padrão (`start`/`total`/`next`) |
| `crm.company.list` | sim | campos filtráveis via `crm.company.fields` |
| `crm.contact.list` | sim | chave `logic` não suportada (irrelevante p/ keyset) |
| `crm.activity.list` | sim | atenção ao filtro `BINDINGS`; só admin vê tudo |
| `user.get` | **não confirmado** | `start = -1` documentado, mas filtro `ID` é inteiro/array sem prefixo documentado — manter decisão §4.5 (full-scan com dedup) ou validar em portal de teste |

Fontes (páginas oficiais dos métodos):
- https://apidocs.bitrix24.com/api-reference/crm/leads/crm-lead-list.html
- https://apidocs.bitrix24.com/api-reference/crm/deals/crm-deal-list.html
- https://apidocs.bitrix24.com/api-reference/crm/companies/crm-company-list.html
- https://apidocs.bitrix24.com/api-reference/crm/contacts/crm-contact-list.html
- https://apidocs.bitrix24.com/api-reference/crm/timeline/activities/activity-base/crm-activity-list.html
- https://apidocs.bitrix24.com/api-reference/user/user-get.html

## Ressalvas oficiais que ajustam a fatia 1

1. **Conferir por método em chamada real de teste:** a doc manda verificar
   com uma chamada `start = -1` numa seleção com mais de 50 itens — suporte
   confirmado se a resposta não trouxer `next` e `total` vier `0` ou ausente.
   Ou seja: validação documental destrava o desenho; a prova em portal
   sintético/de teste autorizado continua sendo pré-condição da fatia 1.
2. **Mutação durante a corrida:** a própria doc avisa que exclusões ou
   mudança de permissão entre requisições podem alterar o conjunto — o dedup
   e o sinal de completude do desenho (§4.3/§4.4) continuam necessários.
3. **Conflito com `expectedTotal` (§4.4):** com `start = -1` não há `total`.
   Ajuste proposto: uma chamada preliminar única com `start = 0` e
   `select: ['ID']` só para capturar o `total` esperado, e as páginas
   seguintes em keyset com `start = -1`. Custo: uma contagem por entidade
   por corrida (não por página).
4. **Métodos v2 marcados DEPRECATED:** as páginas de `crm.lead.list`,
   `crm.deal.list`, `crm.company.list`, `crm.contact.list` e
   `crm.activity.list` indicam desenvolvimento encerrado em favor dos
   equivalentes REST 3.0 (mesmos nomes, chamada em `/rest/api/`), e a
   abordagem `start = -1` **não se aplica** à REST 3.0 (navegação própria).
   A extração atual usa os métodos v2 via webhook, então o keyset vale para
   o caminho atual; migração REST 3.0 é decisão/frente separada (Atlas 50/
   Bela 51), fora desta fatia.
5. **Limites de taxa:** a doc recomenda pausa entre requisições e reduzir a
   frequência em erro de limite — converge com a ressalva R1 do G4 (provar
   429 de forma controlada antes de carga real).

## Conclusão para o despacho

Pré-condição documental da fatia 1 **cumprida** para lead/deal/company/
contact/activity. Restam, antes de codar: (a) prova `start = -1` por método
em portal sintético/de teste autorizado (ressalva 1) e (b) despacho formal
da fatia. `user.get` segue fora do keyset até validação própria.
