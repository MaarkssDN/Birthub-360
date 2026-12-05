# PARECER 09-SILAS — ONDA-036 · Pushes Autorizados (`chore/onda-020-security-suite` e fix PR #549)

- **Data:** 2026-11-29
- **Auditor:** Agente 09 (Silas) — Auditor Independente e Gate Final
- **Objeto:** `32-ONDAS-DE-EXECUCAO/ONDA-036/RELATORIO-CONSOLIDADO-ONDA-036.md` + verificação read-only dos SHAs remotos.

## Veredito

**APROVADO** — os dois pushes reportados existem no remoto com exatamente os SHAs declarados, e a evidência de varredura de segredos é coerente com o conteúdo dos commits.

## Evidências reproduzíveis

### 1. SHAs remotos conferem com o relatado

```
$ git ls-remote origin chore/onda-020-security-suite agente/00-recuperacao-onda-consolidacao-20261124
213562c95b454a6ec550b4c6c2715990cfb87735  refs/heads/chore/onda-020-security-suite
a8e5d998c565d338ac0f943a643dc18faa27727e  refs/heads/agente/00-recuperacao-onda-consolidacao-20261124

$ gh pr view 549 --json headRefOid,state,title
{"headRefOid":"a8e5d998c565d338ac0f943a643dc18faa27727e","state":"OPEN",
 "title":"recuperacao(onda): consolidacao-20261124 — hotspots, testes e exceções (8 commits)"}
```

Ambos batem com o relatório §2 (`213562c95b`) e §3 (`a8e5d998c5`, fast-forward `19b7794feb..a8e5d998c5`). O head do PR #549 remoto é o commit do fix ONDA-018 — consistente.

### 2. Escopo dos pushes

- `chore/onda-020-security-suite` @ `213562c95b`: 1 commit sobre `origin/main` (`9dbb4445c9`), 7 arquivos (`.github/workflows/ci.yml`, `.gitleaks.toml`, `.gitleaksignore`, `package.json`, `scripts/ci/security-gate.mjs`, `tests/security/security-inventory.json`, `vitest.security.config.ts`). **Atenção de propriedade:** o commit toca `.github/workflows/ci.yml` e `package.json` — slots que exigem aprovação do Agente 00; o push foi explicitamente autorizado pela missão ONDA-036, então está coberto, mas o parecer ONDA-020 correspondente (`09-silas-parecer-onda020-security-gate-20261129.md` em `audit_independent_works`) já havia marcado APROVADO_COM_RESSALVAS.
- Fix `a8e5d998c5` no PR #549: 4 arquivos de CI/E2E (`ci.yml`, `commercial-v3-api-smoke.spec.ts`, `e2e-server.ts`, `commercial-v3-llm-stub.ts`), +45/-1 — exatamente o fix de flake documentado em ONDA-018/T06, sem arquivos fora do escopo.

### 3. Evidência de gitleaks

O relatório declara gitleaks 8.30.1 instalado via winget e execuções `gitleaks git --log-opts` por range com "no leaks found" em ambos os pushes, complementadas por grep de padrões. Não é possível reexecutar a varredura histórica de forma independente sem o binário, mas:
- a única ocorrência de padrão sensível nos diffs é placeholder documental em `.gitleaks.toml` (benigno, declarado);
- o commit `213562c95b` **não** envia `firebase-applet-config.json` nem `.env.codespace` — verificado pelo escopo do commit (7 arquivos listados);
- PEND-179 (exposição pré-existente de `google_api_key` e secret alerts) permanece corretamente classificado como **pré-existente**, não agravado pelo push.

### 4. Checks de CI

Relatório registra `validate-agent-rules` ✅, `secret scan` ✅, `Dependency Review` ❌ por vulnerabilidades pré-existentes do default branch (não introduzidas pelo push — diff não toca dependências). Comportamento plausível e honestamente reportado.

## Ressalvas

1. Não reexecutei gitleaks (ferramenta não verificada nesta sessão); aceitei a evidência documentada + verificação independente de escopo/grep.
2. `Dependency Review` vermelho no PR #549 é pendência pré-existente que o Orquestrador deve tratar — não é defeito da ONDA-036.
3. A prova real do fix de flake (15 runs E2E / `application gate`) permanece pendente em CI — acompanhar.

## Reprodutibilidade

`git ls-remote`, `gh pr view`, `git show --stat` dos SHAs — todos somente-leitura.
