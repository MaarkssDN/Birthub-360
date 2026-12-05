# PARECER 09-SILAS — ONDA-029 · T03 · Sanitização de PII (AuditLog/DLQ)

- **Auditor:** Agente 09 (Silas) — auditoria independente, somente leitura
- **Data:** 2026-11-29
- **Objeto auditado:** commit `991efe6f83572a0a800a40d1b1aafa9ad6bfad51` — branch `onda-029/pii-logs` (local, worktree `locked`; **sem upstream remoto**)
- **Base:** `2f7feeaa2c`
- **Escopo do commit:** `src/lib/security/auditSanitizer.ts` (novo), `src/lib/audit/audit.service.ts`, `src/lib/queue/deadLetter.ts`, `src/lib/audit/__tests__/audit.unit.test.ts`, `tests/unit/lib/queue/deadLetter.test.ts`, `tests/unit/lib/security/auditSanitizer.test.ts` (+261/−13)

## Veredito: **y — APROVADO COM RESSALVAS**

## O que foi verificado de forma independente

| Verificação | Resultado |
|---|---|
| `sanitizeAuditPayload` (V-01) | Correto e defensivo: profundidade máx. 6 com `[TRUNCATED_DEPTH]`, ciclos cortados pelo limite de profundidade, `bigint`→string, `Buffer` omitido, `Date`→ISO, chaves de credencial (`AUDIT_SENSITIVE_KEY`, regex ampliada vs. deadLetter) → `[REDACTED]` em qualquer nível, strings passam por `maskPiiInText` (CPF/CNPJ/email/telefone → `[*_OCULTO]`). Módulo próprio sem ciclo de import. |
| Integração `AuditService.log` | `details` agora serializa `sanitizeAuditPayload({device, beforeState, afterState})` antes do `JSON.stringify` — choke point correto; estrutura JSON e campos forenses preservados. |
| `deadLetter.ts` (V-02) | `maskPiiInText` aplicado em `sanitize()` (strings de payload, ex.: `phoneE164`/`body`/`email`) e em `sanitizeError()` após os replaces de segredo — ordem correta (PII mascarada por último, cobre o que replaces não tocam). |
| Dependência `piiMask.ts` | Pré-existente no SHA (não criado pelo commit) — sem dependência nova. |
| Testes novos | `auditSanitizer.test.ts` (77 linhas) cobre máscara PII, redação de credenciais aninhadas, tipos primitivos/Date, ciclo e profundidade; imports relativos corretos. Alterações em `audit.unit.test.ts` e `deadLetter.test.ts` acompanham o comportamento. |
| Vazamento de segredo/PII nos artefatos | Nenhum — o commit só adiciona mascaramento. |

## Ressalvas

1. **Vitest NÃO executado** — mesma falha de ambiente reproduzida (node_modules incompleto na worktree; `pii-logs` está `locked`, sinal de sessão interrompida). Sem prova de verde. Exigido: instalação limpa + `vitest run` dos 3 arquivos de teste.
2. **Gap de design (não bloqueante, registrar):** `sanitizeValue` retorna **instâncias de classe sem iterar** ("serializam como vieram"). Se `beforeState`/`afterState` contiverem instância de classe com PII em campos próprios enumeráveis, o `JSON.stringify` final a serializará **sem máscara**. Prisma retorna plain objects, então o risco prático é baixo — mas um consumidor futuro que passe classe/SDK vaza PII. Recomendo follow-up: serializar via `JSON.parse(JSON.stringify())` antes de sanitizar, ou iterar campos enumeráveis também para não-plain objects.
3. **Correção prospectiva apenas:** PII já persistida em `AuditLog.details`/DLQ não é sanitizada retroativamente (declarado pelo executor; expurgo/anonimização é escopo de onda futura — registrar no inventário via Agente 00).
4. **`PHONE_REGEX` pode mascarar sequências numéricas não-telefone** em textos livres (falso positivo aceitável para segurança, mas pode degradar forense de `AuditLog.details` — ciência, não correção).
5. **Branch não publicada** — risco de perda do único commit da branch.

## Diagnóstico para o Agente 00

- **Onda/Tarefa:** ONDA-029 / T03 · **PEND:** PEND-180 (V-01/V-02 da ONDA-009-T06) · **Arquivos:** `auditSanitizer.ts`, `audit.service.ts`, `deadLetter.ts` + 3 testes · **SHA:** `991efe6f83…`
- **Problema:** testes sem execução; gap de sanitização em class-instances; worktree locked por sessão morta.
- **Correção necessária:** rodar vitest; decidir se o gap de class-instance vira follow-up; destravar worktree após preservação.
- **Teste obrigatório:** `vitest run tests/unit/lib/security/auditSanitizer.test.ts src/lib/audit/__tests__/audit.unit.test.ts tests/unit/lib/queue/deadLetter.test.ts`.
- **Critério de aceite:** suite verde; `AuditLog.details` gravado sem CPF/CNPJ/email/telefone/credenciais em payload de teste.
- **Dependência:** nenhuma técnica; operacional = destrave de worktree pelo Agente 00.
- **Responsável pela retomada:** executor ONDA-029 / Agente 00.
