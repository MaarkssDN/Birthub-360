# DEM-20261210-SCHEMATHESIS-TRIAGEM — Triagem por operação dos achados reportados do Schemathesis

- Status: PLANEJADA
- Prioridade: normal
- Responsável principal: Agente 21 (Zara) — contratos de API, OpenAPI e schemas Zod
- Agentes participantes: 21, 22 (Hugo, camada HTTP), 04 (Téo, contratos/integração), 09 (Silas, auditoria)
- Dependências: PR #567 mergeado em `main` (`ceca45a4`, 2026-12-10); `DEM-20261209-SCHEMATHESIS-VALIDACAO`
- Bloqueios: nenhum

## 1. Objetivo e escopo

Triar, por operação, os achados que o gate do Schemathesis passou a apenas **reportar** (decisão do Marcelo no #567),
corrigindo o contrato (`docs/openapi.yaml`) ou o comportamento do endpoint conforme o caso. Fora de escopo: alterar o
critério do gate (5xx, ST204, ST108, ST302 e erros de execução seguem bloqueantes) e mudanças de produto.

Números observados no SHA auditado `76d25448` (um run; variam com a semente do fuzzer): ST202 "request válido
rejeitado" 233 casos em 225 operações; ST201 "request inválido aceito" 44 casos em 44 operações; ST103 "status não
documentado" 33 casos em 31 operações. O Silas verificou que nenhum ST201 é de autenticação.

## 2. Critérios de aceite

### 2.1 Obrigatórios

1. Lista por operação (método + rota), classificada em: contrato desatualizado, defeito do endpoint, ou ruído esperado do fuzzer, com a evidência de cada uma.
2. Cada defeito de endpoint corrigido com teste de regressão (sucesso e falha); cada contrato desatualizado corrigido em `docs/openapi.yaml`, passando `verify:openapi-drift`.
3. Itens que ficarem como "ruído esperado" documentados com a razão, para não serem redescobertos.
4. Parecer APROVADO do Agente 09 na revisão exata da entrega.

### 2.2 Opcionais

- Reduzir as 43 operações (em sua maioria `{id}`) que só recebem 401/403 no fuzz no SHA `76d25448` — no SHA mergeado `68c197cd` o fuzz registrou 21 — e ficam sem cobertura autenticada; a causa não foi estabelecida (O-3 do parecer do Silas). Hipótese a verificar: o fuzzer não encontra um recurso existente para o `{id}`.
- Investigar ST302 em `POST /contacts` → `DELETE /contacts/{id}`: apareceu em um único run (`2cf5bf21`). O fuzzer apagou a empresa antes do contato, e o soft delete em cascata de `contacts` ao apagar a empresa (DEBT-0019) devolve 404 ao apagar o contato. Não ocorreu nos SHAs aprovados. Decidir se o fuzzer deve excluir essa combinação ou se a cascata deve ser documentada no contrato.

### 2.3 Decisões humanas

- Eventual promoção de ST201/ST202/ST103 de volta a bloqueantes depois da triagem (decisão do Marcelo).

## 3. Registro

- 2026-12-10: demanda aberta pelo Agente 00 após o merge do #567, a partir do parecer do Agente 09 (`.agents/reviews/09-parecer-pr567-ponta-68c197cd.md`).
