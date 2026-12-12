Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 21 Zara (contratos de API / OpenAPI) — PR #726 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/21-openapi-contrato-residual → main
Hash/Commit Auditado: b2c8f98744a580692e030319095e5953ed986434 (base main@3ca0d2eca; 1 commit; escopo: git diff 3ca0d2eca..b2c8f987, 2 arquivos, +64/−12)

## Arquivos auditados (sha256, 16 primeiros hex)
- `docs/openapi.yaml` — 3f220772557dd505
- `tests/unit/contracts/openapi-residual-contract.test.ts` — c967bb7c10f547d2

## Verificações de Gate
- [x] P1-P4: duas mudanças de contrato e um teste; sem alteração de código de produção.
- [x] Propriedade: `docs/openapi.yaml` tem exceção autorizada pelo 00 (informada na demanda); o teste é novo.
- [x] Segurança/LGPD/Tenancy: o contrato passa a descrever corretamente que `userId`/`organizationId` do `swarm/learn` vêm só da sessão (reforça o isolamento de tenant).
- [~] Evidências: conteúdo conferido contra o código; **o job de fuzz do CI está vermelho por defeito pré-existente da `main` que não é deste PR** (ver Achados).

## Evidências reproduzidas (auditor)
Conferência do contrato contra o código da `main` (3ca0d2eca):
- **`POST /agent/swarm/learn`** (`src/features/intelligence/routes/agent.routes.ts:445-464`): o handler lê `const { id: userId, organizationId } = req.user`, **não lê o corpo**, e responde `{ success, learnedGuidelines, pendingApproval: Boolean(guidelines) }`. O contrato novo remove o `requestBody` (`userId`/`organizationId` no corpo vazariam o AuditLog entre tenants) e acrescenta `pendingApproval: boolean` — **confere**. O texto cita a aprovação em `/agent/swarm/learn/approve`, que existe (linha 542).
- **Webhook de entrada do Bitrix** (`bitrix.webhook.ts:259-302`): o handler lê o timestamp de `x-bitrix-timestamp`, `x-timestamp` ou `body.ts`; timestamp inválido/ausente → **401**; `auth.application_token` ausente → **401**; conexão inexistente, sem eventos de entrada ou sem `webhookSecret` → **404 genérico** (não confirma a existência do id); token que não confere → **401**. O contrato novo declara o header `x-bitrix-timestamp` (opcional, com a explicação das alternativas), `auth.application_token` obrigatório (`minLength: 1`), `ts` opcional e as respostas 401/404/400 — **confere em todos os pontos**.
- `tests/unit/contracts/openapi-residual-contract.test.ts` → 2 testes passam; a pasta `tests/unit/contracts` inteira → **12 arquivos / 80 testes passam**. `docs/openapi.yaml`: YAML válido, 0 chaves duplicadas, 498 paths. `npm run verify:openapi-drift` → "Nenhuma deriva estrutural".
- CI do SHA (24 checks): 20 success, 3 skipped, **1 failure: "Schemathesis — fuzz do OpenAPI contra app de teste"**; SonarCloud/SonarQube success.

## Achados e Pendências
**Nenhum achado OBRIGATÓRIO no diff do PR.**

**A falha do fuzz NÃO vem deste PR — é defeito pré-existente da `main` (REQUER OUTRO AGENTE).** O gate do Schemathesis (`schemathesis-gate.py`) bloqueou por **1 caso ST101 (500)** em `GET /api/lgpd/audit-logs?limit=-31064589335158673408` (run do job 149430513588; `reportados=3 bloqueantes=1`). O PR não toca essa rota. Causa raiz em `src/features/lgpd/lgpd.routes.ts:97`: `const limit = Math.min(Number(req.query.limit) || 50, 100);` deixa passar **negativos** (`-5` → `-5`; `-31064589335158673408` → `-3.1e19`), e o Prisma recusa o `take` fora do inteiro seguro com 500 (reproduzi a aritmética em Node). Como o fuzzer é aleatório, o defeito reaparece em qualquer PR que dispare o job de fuzz (aqui disparou porque o PR altera `docs/openapi.yaml`). Correção sugerida, de uma linha, para o dono do domínio LGPD: usar `clampQueryLimit(req.query.limit)` de `src/shared/http/queryLimit.ts` (negativo/zero/inválido → 50; teto 200) e documentar o `limit` no contrato. Não a apliquei (não corrijo código dos autores).

### OPCIONAL
- **O-1** O corpo do webhook é `application/x-www-form-urlencoded` e o servidor lê chaves aninhadas (`auth[application_token]`, via `express.urlencoded({ extended: true })`). O contrato descreve `auth` como objeto sem bloco `encoding`; no padrão do OpenAPI 3.0 o objeto seria serializado de forma achatada e o fuzzer nunca produz um pedido igual ao do Bitrix real (vira 401 → relato ST202, que já é só reportado). Para o contrato descrever o pedido real, acrescentar `encoding: { auth: { style: deepObject, explode: true } }`.
- **O-2** O teste só afirma a estrutura do próprio `openapi.yaml`; a equivalência com o comportamento real (que eu conferi acima) não é testada por ele. Aceitável para um teste de contrato.

## Decisão
**APROVADO** (commit b2c8f98744a580692e030319095e5953ed986434) para o conteúdo do PR: o contrato confere com `agent.routes.ts` e `bitrix.webhook.ts`, e os testes de contrato passam.

- **Declaração obrigatória:** o check "Schemathesis — fuzz" deste SHA está **vermelho** e eu **não o declaro verde**. A causa é o defeito pré-existente acima, não o diff. Para o merge, o 00 precisa corrigir o defeito na `main` primeiro ou re-executar o job (o fuzz é aleatório); eu não pude re-executar.
- Qualquer alteração depois deste SHA invalida a aprovação. Este parecer não autoriza merge (ordem expressa do Marcelo).
