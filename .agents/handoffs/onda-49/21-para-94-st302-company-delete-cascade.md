De: 21 (Zara)
Para: 94 (Tess)
Onda: 49
Status: aberto
Prioridade: normal
Bloqueador-ref: N/A
Sprint destino: a definir pelo 00

> INFORMATIVO: nenhuma alteração de workflow/CI deve ser feita até decisão do Marcelo (ordem do 00).

## Problema
O gate do job "Schemathesis — fuzz do OpenAPI" trata `ST302 Created resource not found` como BLOQUEANTE, mas o caso observado é comportamento legítimo, não defeito.

## Arquivo(s) envolvido(s)
- `.github/workflows/api-schema-fuzz.yml` (gate de severidade; dono 94)
- `src/features/companies/infra/PrismaCompanyRepository.ts:182-195` (soft delete em cascata, DEBT-0019)
- `prisma/schema.prisma` (`Contact.company` com `onDelete: Cascade`)

## Evidência
- Main, run 48649058831, job 149519151956: `POST /contacts {"companyId":"cmxi3z3f…"}` → `DELETE /api/companies/cmxi3z3f…` (mesmo id) → `DELETE /contacts/{id}` = 404.
- PR #738, job 149560359133, replay ONmacG: `POST /contacts` → `DELETE /api/companies/…` → `POST /lgpd/opt-out` → `GET /contacts/{id}` = 404. O corpo do POST /contacts está truncado no log: o vínculo com a empresa apagada é o mais provável, NÃO confirmado.
- `DELETE /companies/{id}` faz soft delete em cascata de contatos e leads; leituras filtram `deletedAt: null`. O opt-out (`recordContactOptOut`) só atualiza `customFields` e não remove o contato.
- O contrato passa a documentar o cascade (PR de doc do 21).

## Alteração necessária (duas opções; escolha DEPENDE de decisão do Marcelo)
A. ST302 só reporta (não bloqueia) para esta sequência, como já ocorre com ST201/ST202/ST103.
B. Excluir `DELETE /companies/{id}` das sequências stateful do fuzz (como já se faz com operações que derrubam a sessão).

## Teste esperado
Novo run do job sem falha bloqueante de ST302 por essa sequência, sem esconder ST302 de outras operações.

## Contexto adicional
Mudar o cascade seria alterar regra de negócio/LGPD e schema (11/12): fora do escopo.
