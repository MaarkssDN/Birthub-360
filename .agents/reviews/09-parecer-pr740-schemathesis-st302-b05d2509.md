Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 94 Tess — gate Schemathesis: ST302 só reporta na sequência `DELETE /api/companies/{id}` (DEBT-0019; decisão do Marcelo via 00) — PR #740 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/94-schemathesis-st302-companies → main
Hash/Commit Auditado: b05d2509fa655d4bbfba5c62924f798945c8754e (base main@3ca0d2eca; 1 commit; 2 arquivos, +60/−6)

## Arquivos auditados (sha256, 16 primeiros hex)
- `scripts/ci/schemathesis-gate.py` — d0c36f313fc3a3f8
- `.github/workflows/api-schema-fuzz.yml` — f1e0dfcc823ed36e (comentário + 1 linha de código)

## Verificações de Gate
- [x] P1-P4: mudança mínima; o workflow só passa `--junit schemathesis-junit.xml` ao gate (o arquivo já era gerado por `--report junit,json` e já subia como artefato).
- [x] Propriedade: `.github/workflows/**` é do Agente 94 (MATRIZ_PROPRIEDADE linha 138); o PR é do 94. `verify:ownership` emite 1 AVISO não bloqueante apontando "Agente 08" para esse caminho (quirk do verificador, que contradiz a matriz; sem handoff necessário porque o autor é o dono). `scripts/ci/**` não tem dono exclusivo listado.
- [x] Nenhum check desligado: o diff do workflow não altera flags do `schemathesis run` (todos os checks seguem ativos), nem `continue-on-error`, nem `if:`. ST101/ST102/ST108/ST204 e os demais seguem bloqueantes.
- [x] Sonar não tocado (nenhum arquivo de Sonar no diff: `git diff --stat` = só os 2 arquivos).
- [x] Evidências: reproduzidas por mim.

## Evidências reproduzidas (auditor)
- **Bateria de 15 casos sintéticos** (JUnit/JSON montados por mim, rodando o gate do SHA): 13 como esperado, incluindo: só sequência company-delete → exit 0 (reporta); ST302 misto → exit 1; ST302 de outra sequência → exit 1; JUnit ausente → 1; XML malformado → 1; formato de JUnit inesperado → 1; `DELETE /companies/{id}/contacts` (subrecurso) → 1; JSON com ST302 mas JUnit sem ST302 → 1; ST302 + ST101 → 1; sem `--junit` (modo de `schemathesis-isolated-ops.sh`, que chama o gate sem a opção) → 1 (falha fechada); regressão ST201/ST202/ST103 só reporta; ST108 bloqueia; zero operações → 1. **Falha fechada confirmada.** Os 2 que divergiram são os limites descritos em O-1 e O-2.
- **Formato REAL do JUnit (prova contra o gate, não só sintético):** instalei `schemathesis==4.33.4` (a versão fixada no workflow, 361) em venv de scratch e rodei contra uma API mínima local minha (empresa → contato com `companyId`, cascata ao deletar empresa). O Schemathesis produziu um ST302 real cuja cadeia de `curl` contém `DELETE /api/companies/<id>`. O JUnit real traz `N. Test Case ID: …` e as linhas `curl`. O gate no SHA com o JUnit/JSON reais: **exit 0, ST302 "só sequências com DELETE /companies/{id} (1 caso(s))"** e ST201/ST202 reportados. **Controle negativo:** troquei no mesmo JUnit a linha `DELETE /api/companies/<id>` por outra rota → **exit 1**, "1 caso(s) ST302 fora da sequência". Ressalva: o JUnit é da v4.33.4 contra o meu mock; **o JUnit do job real do repositório não foi obtido** (download de artefato bloqueado pela rede da sessão), então a compatibilidade com a saída real do job é provada pelo formato do Schemathesis, não pelo artefato do job.
- `py_compile` do gate OK. `actionlint`: NÃO EXECUTADO por mim (ferramenta ausente); a autora declara exit 0, não verificado.
- **Job real do Schemathesis neste SHA** (`149602175026`): em andamento no fechamento → NÃO ATESTADO. Na base main o job falha por ST101 (3) bloqueantes, defeito pré-existente (`GET /api/lgpd/audit-logs`, limit negativo), que este PR **não** resolve: o job do PR tende a continuar vermelho por ST101 mesmo com o ST302 resolvido. Isso não é falha deste diff.
- CI do SHA no fechamento: `SonarQube`, `application gate`, Schemathesis e CodeQL JS em andamento; nenhuma falha concluída vista.

## Achados e Pendências
Nenhum achado OBRIGATÓRIO.

### OPCIONAL
- **O-1** O gate não cruza a contagem do JSON (`count`) com os casos vistos no JUnit: com JSON ST302=3 e JUnit com 1 caso de company, ele reporta os 3. Sugestão: bloquear se `count` > casos ST302 identificados no JUnit.
- **O-2** `COMPANY_DELETE_RE` casa `curl -X DELETE … /api/companies/…` em qualquer parte da linha, inclusive dentro de query string de outro DELETE (`DELETE /api/contacts/x?from=/api/companies/y` seria reportado). Improvável em fuzz real; ancorar no path do host fecharia o caso.
- **O-3** O critério é "a cadeia contém DELETE company", não "o recurso 404 é o vinculado àquela empresa": um ST302 de recurso não relacionado, na mesma cadeia, seria reportado. Aceitável pela decisão do Marcelo (a fonte do ST302 é o cascade), mas é uma heurística.
- **O-4** Registrar na DEM de Schemathesis a data de revisão desta exceção (remover quando o cascade deixar de ser fuzzado).

### DECISÃO HUMANA
Nenhuma nova (a regra implementada é a decisão já tomada pelo Marcelo).

## Decisão
**APROVADO** (commit b05d2509fa655d4bbfba5c62924f798945c8754e): o gate reporta ST302 somente quando todos os casos ST302 do JUnit têm `DELETE /api/companies/{id}` na cadeia, mantém falha fechada, não desliga nenhum check e não toca Sonar.

- Não atesta o resultado do job real nem CI pendente; o job do PR pode seguir vermelho por ST101 pré-existente. Qualquer alteração depois deste SHA invalida a aprovação. Não autoriza merge (exige ordem expressa do Marcelo).
