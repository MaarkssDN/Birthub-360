Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 00 Astra — registro documental das exceções ao freeze (E1 Mapa §11, E2 Blueprint 45) — PR #772 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/00-registro-excecoes-freeze → main
Hash/Commit Auditado: 3a5a568800803f00824c9d3333318395d42ecd5d (base main@b196584f7, que ainda é a ponta da main; 1 commit; 3 arquivos, +44/−0, só documentação)

## Arquivos auditados (sha256, 16 primeiros hex)
- `docs/orchestration/demands/DEM-20261211-EXCECOES-FREEZE.md` (novo) — de781ce846b5bd9e
- `docs/orchestration/demands/INDEX.md` (+1 linha) — 10f45447c2729742
- `docs/orchestration/ACTIVITY-LOG.md` (+1 linha) — c7d4a2fe980a4aae

## Verificações de Gate
- [x] Escopo: só documentação, 0 linhas removidas, nenhum código/config/workflow/`package.json` tocado.
- [x] Propriedade: ficha nova, `INDEX.md` e `ACTIVITY-LOG.md` são do Agente 00 (PROTOCOLO.md); o autor é o 00. `verify:ownership` OK (3 arquivos, 0 handoffs).
- [x] Segurança/LGPD: varredura do diff (CPF, e-mail, telefone, chaves, tokens, caminhos locais, IPs): **nada encontrado**. Cita o nome "Marcelo" e agentes, sem dado pessoal.
- [x] Evidências: reproduzidas por mim, exceto o que depende do chat do 00 (abaixo).

## Verificação dos 6 critérios do 00
1. **Não amplia além do confirmado — CONFERE, com a limitação abaixo.** A ficha diz expressamente que o freeze "continua valendo como regra geral", lista só E1 (4 itens nomeados) e E2 (Fase 0 + Ondas 0–3, produção NO-GO) e proíbe ampliação (§1 "Fora do escopo", §6 "nenhuma outra ampliação"). Nada autoriza código, merge ou deploy. **NÃO VERIFICÁVEL por mim:** a frase literal do Marcelo ("Sim, aprovei essas exceções, pode registrar") e a pergunta do 00 a que ela responde moram no chat do 00; vejo só o registro dele. A ficha não reproduz a pergunta/lista que o Marcelo respondeu com "essas" (ver O-1).
2. **O que o 00 não presenciou está marcado como relatado — CONFERE.** E1/E2 constam como "Texto relatado ao 00"; a ficha declara que "O 00 não leu o documento Blueprint 45", que a regra de publicação (12:52) é "relatada", que os PRs #765/#768/#769 foram ligados a E2 por texto relatado e "o 00 não auditou". Corroboração independente que encontrei: o repositório já cita "Blueprint 45, Onda 0A" (`ci.yml`, Mailpit) e os títulos dos PRs #765 ("Onda 0C"), #769 ("Onda 0B") e #768 ("Onda 1") — compatíveis com o programa descrito; isso prova que o programa existe, não que o Marcelo o aprovou.
3. **Decisão de fundo cortada NÃO registrada — CONFERE.** §2.3 e o `ACTIVITY-LOG` registram só que ela "chegou cortada" e está pendente de reenvio; nenhum conteúdo da decisão aparece.
4. **Sem segredo/PII — CONFERE** (varredura acima).
5. **Formato do `_TEMPLATE` — PARCIAL (OPCIONAL).** Cabeçalho de 6 campos, §1 e §2 (2.1/2.3), §4 e "Resultado final" seguem o modelo; faltam §2.2, §2.4, checklist, §8 (parecer), §10/§11 e a numeração difere (§3/§5/§6 próprios). Precedente: as fichas `DEM-20261210-HOTSPOTS-MODULARIZACAO` e `DEM-20261209-SCHEMATHESIS-VALIDACAO` também adaptam o modelo. Status `EM_VALIDAÇÃO` é válido (PROTOCOLO.md).
6. **Texto sobre o #754 — CORRETO.** Verifiquei por `gh`: #754 (`agente/99-seguranca-endurecimento`, rascunho, "endurecimento Vito") **modifica `package.json` e remove `pnpm-lock.yaml`** (também remove `pnpm-workspace.yaml` e altera `.nvmrc`, `.gitleaks.toml`, `.github/codeql/codeql-config.yml`). AGENTS.md §15 exige aprovação explícita do 00 para `package.json`/lockfile; não há comentário de aprovação no PR. "Não concedida até haver parecer do 09 e decisão do Marcelo" é coerente com a governança. **Ressalva:** a frase omite que o #754 mexe também em allowlist de gitleaks e config do CodeQL (superfície de segurança); sugiro citar (O-3). Este parecer **não audita nem aprova o #754**.

## Outras verificações
- §5 liga DEM-001 ao #746 (título cita "DEM-20261211-001") e DEM-003 ao #748 (título cita "DEM-20261211-003", mergeado) — conferem; DEM-004→#747 (mergeado, `requireRole` no reconnect) é plausível mas o PR não cita o ID. DEM-002 e 005–014 não são verificáveis no repositório.
- CI no SHA: 13 checks "queued" e 2 "skipped" no fechamento — nenhum executado; para documentação, o relevante é `validate-agent-rules`/Sonar/secret scan, que não atesto.

## Achados e Pendências
Nenhum achado OBRIGATÓRIO.

### OPCIONAL
- **O-1** Reproduzir na §4 a pergunta (ou a lista exata de E1/E2) que o 00 fez ao Marcelo, ou anexar o trecho do chat, para que "essas exceções" seja auditável sem acesso ao chat do 00.
- **O-2** A §5 cria `DEM-20261211-001…014` como "demandas do dia" mas, no SHA, **só existe a ficha desta DEM**; `INDEX.md` não lista nenhuma das 001–014 (PROTOCOLO: INDEX é a fonte canônica de status). Registrar as fichas/INDEX ou dizer "a registrar". A condição "MFA e convite por link só depois da DEM-005 e com autorização individual do Marcelo ao 96" é regra operacional do 00 (não do Marcelo) — rotular como tal.
- **O-3** Citar no texto do #754 os arquivos de varredura de segredos/SAST alterados (gitleaks, CodeQL).
- **O-4** Alinhar a ficha ao template completo ou registrar que é ficha de registro simplificada.

### DECISÃO HUMANA
- O mérito das exceções E1/E2 (liberar MFA, convite por link, entitlements/billing, importação e o programa Blueprint 45) e a "decisão de fundo" cortada continuam do Marcelo; este parecer não as valida nem as nega.

## Decisão
**APROVADO** (commit 3a5a568800803f00824c9d3333318395d42ecd5d): a ficha, o INDEX e o ACTIVITY-LOG cumprem os 6 critérios do 00, não ampliam as exceções, marcam o que é relatado, não registram a decisão cortada, não têm segredo/PII e descrevem corretamente o #754.

- Limitação: a autenticidade da confirmação do Marcelo repousa na atestação do 00 (chat não acessível a mim). Não atesto CI (não executado). Qualquer alteração depois deste SHA invalida a aprovação. Não autoriza merge (exige ordem expressa do Marcelo).
