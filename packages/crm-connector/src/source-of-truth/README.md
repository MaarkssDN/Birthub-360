# Fonte-da-verdade configurável (N16)

O cliente decide quem manda — o Birthub ou o CRM externo — por entidade
(`lead`/`deal`/`contact`/`company`) e, opcionalmente, por campo.

- `resolveAuthority(config, entity, field?)` — precedência: campo > entidade >
  padrão do cliente > fallback seguro (`crm`: nada é escrito no CRM do cliente
  sem escolha explícita).
- `decideSync(config, intent)` — dada a direção (`inbound` CRM → Birthub,
  `outbound` Birthub → CRM) e os campos alterados, devolve o que flui, o que
  fica barrado e o motivo em pt-BR. Intenção de outro tenant/conexão é erro.
- `validateSourceOfTruthConfig(config)` — erros (não salvar) e avisos
  (bidirecional gera conflitos; exceção redundante) para a tela de configuração.
- `describeSourceOfTruth(config)` — resumo em pt-BR para revisão do cliente.

Relação com o N12 (`sync-conflicts`): aqui decide-se a direção permitida antes
do conflito; só `bidirectional` deixa os dois lados editarem, e a divergência
desse caso é resolvida pelo N12.

Fora deste módulo (handoffs): persistência da configuração (11/12/13), fiação
no motor de sync (52/53), export no `index.ts` do pacote (50) e tela (Squad 30).
