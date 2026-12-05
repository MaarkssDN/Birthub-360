# PARECER 09-SILAS — ONDA-029 · T02 · Alertas GitHub / SSRF

- **Auditor:** Agente 09 (Silas) — auditoria independente, somente leitura
- **Data:** 2026-11-29
- **Objeto auditado:** commit `8b9d3050a676a352797aadaa9be2b9a950a38473` — branch `onda-029/security-alerts` (local; **sem upstream remoto**)
- **Base:** `2f7feeaa2c`
- **Escopo do commit:** `src/features/prospecting/services/cnpj.ts` + `tests/unit/features/prospecting/services/cnpj.service.test.ts` (novo) (+96/−17)
- **Worktree:** `D:\Github\Birthub-360-worktrees\onda-029-security-alerts`

## Veredito: **y — APROVADO COM RESSALVAS**

## O que foi verificado de forma independente

| Verificação | Resultado |
|---|---|
| SSRF `cnpj.ts` (CodeQL #173/#174) | **Correto.** `fetch` cru substituído por `fetchWithTimeout(input, init, timeoutMs, allowedHosts)` — ordem de argumentos confere com `src/lib/http.ts:46-50`. Hosts fixos `brasilapi.com.br`/`minhareceita.org` como constantes; `allowedHosts` rejeita host divergente (`DisallowedHostError`) antes do fetch. Input do usuário influencia **apenas o path** e só após `^\d{14}$` — injeção de host impossível por construção. |
| Validação CNPJ | `cleanCnpj` exige exatamente 14 dígitos; entradas inválidas retornam `null` sem chamar provedor. |
| Teste unitário novo | Bem-formado: mock de `fetchWithTimeout`, cobre rejeição de input inválido, host fixo allowlistado, path = só dígitos, fallback Minha Receita e falha dupla → `null` sem fabricação. Caminhos de import relativos corretos (5 níveis até a raiz). |
| Vazamento de segredo no diff | Nenhum. |

## Ressalvas

1. **Vitest NÃO executado — reproduzi a falha de ambiente.** Worktree tem `node_modules` incompleto (`.bin` vazio; `vitest` falha no startup com `ERR_MODULE_NOT_FOUND: @jridgewell/sourcemap-codec`). O teste existe e é coerente, mas **não há prova de verde**. Exigido: `npm ci`/`pnpm install` limpo + `vitest run` do arquivo, ou execução no CI.
2. **Trabalho T02 NÃO commitado na worktree (achado de recuperação).** `git status` da worktree `onda-029-security-alerts` mostra modificações não commitadas: `src/features/notifications/templates/sanitizer.ts` e `src/lib/zodSanitizer.ts` (correções ReDoS polynomial-backtracking, comentários ONDA-029-T02), `src/features/api-keys/apiKey.service.ts` (justificativa CodeQL js/insufficient-password-hash), `package.json`/`pnpm-workspace.yaml`/lockfiles (bump `@opentelemetry/auto-instrumentations-node` ^0.79→^0.81.2 + override `effect ^3.22.5` — este último **duplica T01**). Ou seja: parte da remediação de alertas CodeQL (ReDoS) existe só em working tree — **não faz parte do SHA auditado** e está sob risco de perda. Decisão do Agente 00: commitar como continuação de T02 ou descartar.
3. **Triagem dos 10 secret alerts** (T02 amplo) documentada no relatório/CSV, mas a afirmação "google_api_key real apenas no histórico (`30385d46dc`, sanitizado em `dac26ae32f`)" não foi reauditada por mim na íntegra; secret scanning API retornava 404. Pendente reconciliação no painel GitHub Security + **rotação humana da credencial** (bloqueador externo documentado).
4. **Dependabot `effect`** depende do merge de `onda-029/waivers` (T01) — correto, mas acopla T02 ao desfecho da duplicidade ONDA-009.

## Diagnóstico para o Agente 00

- **Onda/Tarefa:** ONDA-029 / T02 · **PEND:** PEND-179 · **Arquivos:** `cnpj.ts` (commitado), `sanitizer.ts`, `zodSanitizer.ts`, `apiKey.service.ts` (NÃO commitados) · **SHA:** `8b9d3050a6…`
- **Problema:** teste sem execução; remediação ReDoS/CodeQL restante existe só em working tree suja; rotação de segredo pendente.
- **Correção necessária:** commitar (novo SHA → reauditoria) ou reverter as mudanças soltas; instalar deps e rodar vitest; reconciliar alertas no GitHub Security.
- **Teste obrigatório:** `vitest run tests/unit/features/prospecting/services/cnpj.service.test.ts` + testes dos sanitizers alterados.
- **Critério de aceite:** suite verde no SHA final; zero achado CodeQL js/request-forgery/js/polynomial-redos aberto sem justificativa formal.
- **Dependência:** T01 (effect/dependabot), ação humana (rotação google_api_key).
- **Responsável pela retomada:** executor ONDA-029 / Agente 00.
