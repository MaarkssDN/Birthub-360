# PARECER 09-SILAS — ONDA-020 (Security Suite Oficial, Security Gate & Gitleaks)

- **Data:** 2026-11-29
- **Auditor:** Agente 09 (Silas) — Auditor Independente e Gate Final
- **Branch / Commit auditado:** `chore/onda-020-security-suite` @ `213562c95b`

## Veredito

**APROVADO_COM_RESSALVAS** — implementação fail-closed sólida para o `Security Gate` e classificação transparente dos achados históricos do Gitleaks sem enfraquecer regras de detecção em produção.

## Evidências Verificadas no Diff (`213562c95b`)

| Item | Arquivo | Verificação |
| :--- | :--- | :--- |
| Config dedicada da suíte | `vitest.security.config.ts` | Ambiente `node`, `fileParallelism: false`, `setupFiles: ['./tests/mocks/setup.ts']`, `include: ['tests/security/**/*.test.ts']`. |
| Inventário canônico | `tests/security/security-inventory.json` | Declara 40 casos em 3 arquivos (`commercialV3.security.test.ts`: 13, `crossTenantIsolation.test.ts`: 7, `rlsPenetration.test.ts`: 20) com `allowedSkips: []`. |
| Gate fail-closed | `scripts/ci/security-gate.mjs` | Falha (`exit 1`) em ausência de config/inventário/arquivos, divergência de arquivos em disco × inventário, divergência de contagem total ou por arquivo, qualquer falha, ou skip não listado em `allowedSkips`. Gera `vitest-report.json` e `security-gate-summary.json`. |
| Integração no CI e `package.json` | `.github/workflows/ci.yml` + `package.json` | Job `security-gate` adicionado e exigido pelo job agregador `build`; `npm test` passa a incluir `npm run test:security`. |
| Allowlist Gitleaks | `.gitleaks.toml` + `.gitleaksignore` | Mantém `[extend] useDefault = true`; restringe allowlist a fixtures/documentos triados e fingerprints exatas por commit+arquivo+regra+linha. Registra `.env.codespace @f0b25e3c` como achado real histórico pendente de rotação. |

## Ressalvas (Não-Bloqueantes)

1. **Execução do gate:** `npm run security:gate` não foi reexecutado nesta sessão por ausência de `node_modules` na worktree de auditoria; validar passagem verde no CI ao integrar.
2. **Ação operacional pendente:** rotação das 3 chaves históricas de `.env.codespace` (`f0b25e3c`) segue como pendência operacional/humana conforme registrado no próprio `.gitleaksignore`.
