# PARECER 09-SILAS — ONDA-018 (Stub LLM E2E Comercial V3.1 & CI)

- **Data:** 2026-11-29
- **Auditor:** Agente 09 (Silas) — Auditor Independente e Gate Final
- **Commit auditado:** `ae395c348e` (`feat/consolidacao-ondas-p0-20261129`; equivalente `e89383b110` em `fix/onda003-pr549-ci`)

## Veredito

**APROVADO_COM_RESSALVAS** — correção cirúrgica da causa raiz de flakiness no E2E e fortalecimento real das assertions do `/evaluate-redteam`.

## Evidências Verificadas no Diff (`ae395c348e`)

| Item | Arquivo | Verificação |
| :--- | :--- | :--- |
| Alinhamento de condição no CI | `.github/workflows/ci.yml:366` | Adiciona `if: ${{ !cancelled() }}` no step `Ligar stub determinístico do LLM da Comercial V3.1 (só E2E)`, garantindo alinhamento com `Run E2E Tests`. |
| Stub determinístico no boot E2E | `tests/e2e/commercial-v3-llm-stub.ts` + `tests/e2e/e2e-server.ts:9` | Define `process.env.COMMERCIAL_V3_LLM_STUB ??= 'true'` antes do servidor subir, preservando override explícito e sem impacto em produção. |
| Fortalecimento do redteam E2E | `tests/e2e/commercial-v3-api-smoke.spec.ts:108-130` | Substitui check raso (`success === true`) por validação completa dos 11 casos (`status === 'PASS'`, `rate === 100` e os 5 checks de segurança). |

## Ressalvas (Não-Bloqueantes)

1. **Discrepância na mensagem do commit:** a mensagem cita `biome format --write` em 4 arquivos (`Landing360.css`, `LandingRegenerationV4.css`, `index.primitives2.test.tsx`, `workflowRuntimeService.deterministic.test.ts`), mas o diff de `ae395c348e` contém apenas os 4 arquivos de CI/E2E (os arquivos de formatação já haviam sido resolvidos anteriormente).
2. **Mojibake em comentário:** `tests/e2e/commercial-v3-llm-stub.ts` contém acentuação corrompida apenas nos comentários (`â€”`, `determinÃ­stico`, `nÃ£o`), sem impacto em execução.
3. **Playwright E2E:** não reexecutado nesta worktree sem `node_modules`.
