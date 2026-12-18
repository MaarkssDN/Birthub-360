Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 21 Zara — OpenAPI `DELETE /companies/{id}` (soft delete em cascata, DEBT-0019) + handoff 21→94 (ST302) — PR #739 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/21-openapi-company-delete-cascade → main
Hash/Commit Auditado: 4fba02e97a23a7fccdfe308266798c2fc483019c (base main@3ca0d2eca; 1 commit; 2 arquivos, +40/−1)

## Arquivos auditados (sha256, 16 primeiros hex)
- `docs/openapi.yaml` — a3bf3cf84f7e240d (+7/−1, só `description` e texto do 204)
- `.agents/handoffs/onda-49/21-para-94-st302-company-delete-cascade.md` — 42f3dcc63173fe6c (novo)

## Verificações de Gate
- [x] P1-P4: mudança apenas textual no contrato; nenhum schema, status code ou parâmetro alterado.
- [x] Propriedade: `verify:ownership` OK (2 arquivos, 1 handoff). O handoff está no local e formato do §18; é informativo e declara que nenhuma alteração de workflow deve ocorrer antes de decisão do Marcelo.
- [x] Segurança/LGPD/Tenancy: sem segredo (nenhum token longo no handoff); nada de tenant tocado. O texto documenta, com fidelidade, um efeito sobre dados pessoais (contatos).
- [x] Evidências: reproduzidas por mim.

## Evidências reproduzidas (auditor)
- **Doc × código** (pergunta do 00): em `src/lib/prisma.ts` (SHA), `delete` de modelo auditável vira `update` com `buildSoftDeleteData` (soft delete; `deletedAt`/`deletedBy`/motivo + AuditLog); no bloco "Cascade Soft Deletes", `model === 'Company'` faz `contact.updateMany` e `lead.updateMany` por `companyId` com motivo "Cascade Soft Delete". `PrismaCompanyRepository.delete` (linhas 182-195) confirma que não há hard delete e que o pré-check de tenant existe. Schema: `Contact.company` e outras relações usam `onDelete: Cascade` (linhas 454, 522, 821, 851…). Todas as afirmações do texto novo (soft delete, `deletedAt`/`deletedBy`, AuditLog, cascata em contatos e leads, inclusive negócios) conferem. Não afirma cascata em atividades — correto, pois só `Lead` cascateia para `Activity` e o `updateMany` interno não reentra no interceptor.
- Afirmação "passam a responder 404": decorre do filtro `applySoftDeleteReadFilter` citado no código; não reproduzi com banco real (NÃO EXECUTADO).
- `npm run verify:openapi-drift`: "Nenhuma deriva estrutural" (81 prefixos, 498 paths). `tests/unit/contracts` (`vitest.unit.config.ts`): **11 arquivos, 78 testes passam**. `npm run test:architecture` parte final (`verify:ownership`): OK. YAML parseia (`js-yaml`). Todos reexecutados por mim.
- NÃO EXECUTADO por mim: `tsc`, lint, build (sem código TS alterado; autora também não executou).
- **Schemathesis** (pedido do 00 para "declarar"): não declarei por ordem; verifiquei. O job na **base main@3ca0d2eca** (`149519151956`) terminou em **failure**, com `ST101 Server error` (3) e `ST302 Created resource not found` (1) bloqueantes pelo gate; os demais são report-only. A sequência ST302 da main é a descrita no handoff. Logo, o vermelho do fuzz é **pré-existente** e este diff (só texto de `description`) não altera nenhum schema. Neste SHA o job `149595538739` estava **em andamento** no fechamento: não atesto seu resultado final.
- CI do SHA: vários checks em andamento/na fila no fechamento (SonarQube, Schemathesis x2, Semgrep, CodeQL, Trivy, RLS, secret scan…); nenhuma falha concluída vista. Não atesto os pendentes.

## Achados e Pendências
Nenhum achado OBRIGATÓRIO.

### OPCIONAL
- **O-1** O handoff diz "O contrato passa a documentar o cascade (PR de doc do 21)" e cita no "PR #738, replay ONmacG … o vínculo com a empresa apagada é o mais provável, NÃO confirmado" — a hipótese está bem sinalizada; recomendo manter assim até haver replay com corpo completo.
- **O-2** Opcional: citar no texto OpenAPI a cascata de `Activity` via leads, ou dizer explicitamente que atividades não são tocadas diretamente, para evitar leitura ambígua.

### DECISÃO HUMANA
- Opção A (ST302 só reporta) × B (excluir `DELETE /companies/{id}` das sequências stateful) do handoff: escolha do Marcelo; alterar o cascade seria mudança de regra de negócio/LGPD/schema (fora do escopo).

## Decisão
**APROVADO** (commit 4fba02e97a23a7fccdfe308266798c2fc483019c), restrito a: texto OpenAPI fiel ao código e handoff informativo conforme §18.

- Ressalva: checks de CI em andamento no fechamento não são atestados por este parecer; falha nova neles reabre a auditoria. O vermelho do Schemathesis na base é pré-existente (prova acima), mas não equivale a gate verde.
- Qualquer alteração depois deste SHA invalida a aprovação. Não autoriza merge (exige ordem expressa do Marcelo).
