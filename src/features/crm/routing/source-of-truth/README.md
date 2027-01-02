# N16 — Fonte-da-verdade configurável por entidade

Quem manda em cada entidade — o Birthub ou o CRM externo conectado — é
escolha do cliente, por entidade (`lead`, `contact`, `company`, `deal`,
`activity`). Este módulo puro resolve essa autoridade e decide cada escrita
antes de ela acontecer.

## Regras

- **Padrão seguro:** sem escolha registrada, o CRM externo manda e o Birthub
  é espelho somente-leitura (write-back desligado). Só liga quando o cliente
  escolhe `birthub` para a entidade ou como padrão do tenant.
- **Precedência:** escolha por entidade > padrão do tenant > padrão seguro.
- **Quem não é autoridade nunca aplica:** `create` encaminha para nascer na
  autoridade e espelhar de volta; `update`, `assign-owner` (roteamento) e
  `change-stage` viram sugestão; `delete` é rejeitado.
- **Falha fechado:** entidade/autoridade desconhecida na config (typo de
  banco/JSON) lança erro — nunca inverte quem manda em silêncio. Config de
  outro tenant não decide escrita (isolamento, §26).
- **Resumo auditável:** `summarizeSourceOfTruth` lista quem manda em quê e
  avisa cruzamentos (ex.: lead no Birthub, negócio no CRM externo).

## Relação com o N12

Autoridade (N16) vem antes do conflito (N12, `sync-conflicts`): o N16 diz
se a escrita pode acontecer e em que direção o sync anda; o N12 resolve o
que fazer quando os dois lados mudaram o mesmo campo apesar disso.

## Limites honestos / handoffs

- Persistência da config por tenant/conexão + RLS: 11 Pietro / 12 Vera / 13 Nilo.
- Tela de escolha por entidade (onboarding/wizard): Squad 30 + 37 Suri.
- Ligação no motor de sync e no roteamento em produção: 50 Atlas / 40 Ravi
  (este módulo decide; quem chama aplica, sugere ou encaminha).
- Padrão seguro e entidades da lista: confirmar com o Marks/40 Ravi antes
  de virar comportamento de produto.
