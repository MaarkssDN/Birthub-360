# Parecer Independente — ONDA-045 / PEND-178 (Waivers Trivy)

- **Auditor:** Agente 09 — Silas (Auditor Independente, Squad 00)
- **Data:** 2026-12-01
- **Branch / Worktree avaliada:** `onda-045/pend178-waivers` (`d:\Github\Birthub-360-worktrees\onda-045-waivers`)
- **Base:** `ae395c348e`
- **Commits auditados:** `7fca35c9da` (entrega técnica) e `f10c456848` (relatório `.agents/runs/20261201-onda-045-waivers-relatorio.md`)
- **Veredito:** **APROVADO**

---

## 1. Escopo e Integridade do Diff (`ae395c348e..f10c456848`)

A entrega respeitou estritamente os princípios **P1–P4** e a propriedade de arquivos:
- `7fca35c9da` (`5 files, +137/-189`): alterou exclusivamente `.trivyignore.yaml`, `docs/security/AUDIT_WAIVERS.md`, `.github/workflows/ci.yml`, `.github/workflows/dependency-review.yml` e `tests/unit/security/trivy-pr-gate.test.ts`.
- `f10c456848` (`1 file, +176`): adicionou apenas `.agents/runs/20261201-onda-045-waivers-relatorio.md`.
- Nenhuma alteração oportunista em `src/`, `package.json` ou lockfiles.

## 2. Reconciliação das 3 Fontes de Waivers

Verificado por inspeção direta e parsing YAML (`node_modules/yaml`):
- **`.trivyignore.yaml`**: YAML válido; `YAML.parse` retorna `{"vulnerabilities":[]}`. Todas as 40 entradas obsoletas foram removidas.
- **`docs/security/AUDIT_WAIVERS.md`**: seção `## Waivers ativos` declara `**Nenhum waiver ativo em 2026-12-01.**`; entradas antigas preservadas em `## Waivers encerrados em 2026-11-24 — triagem POS4 (registro histórico, NÃO autoriza nada)` e decisão registrada em `## Histórico` (2026-12-01).
- **`.github/workflows/ci.yml`** e **`.github/workflows/dependency-review.yml`**: ambos os jobs `dependency-review` possuem `allow-ghsas: ""` (alinhado com zero waivers ativos).

## 3. Verificação Independente dos Lockfiles

Script Node.js executado sobre os três lockfiles varridos pelo Trivy (`pnpm-lock.yaml` e `agente-codigo-local/bun.lock` estão em `skip-files` em `ci.yml:82` e `security-trivy.yml:65`) confirmou as versões alegadas no relatório:
- **`package-lock.json` (raiz):** `deepmerge-ts@8.0.2`, `better-auth@1.7.14`, `dompurify@3.4.17`, `brace-expansion@2.1.7` e `5.0.13`, `nodemailer@10.2.1`, `source-map-js@1.2.2`, `undici@6.29.1`/`7.30.1`/`7.30.2`/`8.12.3`, `@vitest/mocker@4.1.12`, `effect@3.22.5`, `picomatch@4.0.7` (`GHSA-FC5Q-39XC-VJPF` withdrawn upstream em 2026-11-18).
- **`agente-codigo-local/package-lock.json`:** `source-map-js@1.2.2`, `re2js@2.9.1`, `picomatch@4.0.7`; `undici` e `@vitest/mocker` ausentes (`ABSENT`).
- **`landing/package-lock.json`:** `source-map-js@1.2.2`, `picomatch@4.0.7`; demais pacotes alvo ausentes (`ABSENT`).

Todos os 40 IDs removidos de `.trivyignore.yaml` correspondem a dependências já corrigidas nos lockfiles ou advisory retirado upstream.

## 4. Testes, Gates e Segurança

- **`tests/unit/security/trivy-pr-gate.test.ts`:**
  - *Limitação ambiental local:* a worktree `onda-045-waivers` possui `node_modules` incompleto (falha de `npm ci` no Windows documentada no relatório), impedindo a execução direta via `npx vitest` (`ERR_MODULE_NOT_FOUND: Cannot find package 'vite'`) ou apontando para o binário de worktree irmã (`TypeError: Cannot read properties of undefined (reading 'config')` por conflito de instâncias `vitest`).
  - *Validação executada:* inspeção integral das 80 linhas do teste e execução equivalente em Node.js puro (`node:assert/strict` + `./node_modules/yaml`) validando todas as asserções sobre `.github/workflows/security-trivy.yml`, `.trivyignore.yaml` e `docs/security/AUDIT_WAIVERS.md` → **`ALL_ASSERTIONS_PASSED`**.
- **`gitleaks`:** executado sobre `git diff ae395c348e..f10c456848 | gitleaks stdin --no-banner` → `scanned ~37354 bytes (37.35 KB) in 270ms`, **`no leaks found`**.
- **`trivy` CLI:** não disponível neste ambiente Windows; o comportamento após o merge permanece *fail-closed* no CI (`trivy-fs-pr-gate` com `exit-code: '1'`, `severity: HIGH,CRITICAL`).

## 5. Conclusão

Entrega consistente, rastreável, sem vazamento de segredos e com reconciliação completa entre `.trivyignore.yaml`, `docs/security/AUDIT_WAIVERS.md` e os workflows de CI/Dependency Review. **Parecer: APROVADO** para `7fca35c9da` / `f10c456848`.
