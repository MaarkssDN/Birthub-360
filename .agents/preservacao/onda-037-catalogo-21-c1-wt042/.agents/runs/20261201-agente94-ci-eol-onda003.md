# Relatório Técnico — Agente 94 (Tess) · CI `allow-ghsas` + EOL LF + Verificação ONDA-003

- **Agente:** 94 — Tess (CI/CD e Operações Git/Deploy, Squad 90)
- **Data:** 2026-12-01 (conclusão pós-retomada: 2026-12-03)
- **Missão:**
  1. Verificação read-only da árvore exata de `onda-003/ci-format-cont-20261129` (`32a3b99ff70c51c4872b1b885a48b2db2ce49513`).
  2. Hardening EOL LF (`biome.json` + `.gitattributes`) e alinhamento de `allow-ghsas` (`RES-045-01`) em branch aditiva `agente/94-ci-eol-allowghsas` a partir de `3ac2307523c9bbec2e9261d72c6e430536365f3e`.
- **Regras respeitadas:** ZERO merge na `main`, ZERO push/force-push, ZERO deploy, ZERO exclusão de branches/worktrees, ZERO reescrita de histórico, ZERO `npm ci`, ZERO alteração no working tree principal (`D:\Github\Birthub-360`) ou em `32a3b99ff70c`.

---

## 1. Auditoria de Árvore — ONDA-003 (`onda-003/ci-format-cont-20261129` @ `32a3b99ff70c`)

- **Integridade da branch:** `git rev-parse onda-003/ci-format-cont-20261129` permanece inalterado em `32a3b99ff70c51c4872b1b885a48b2db2ce49513`.
- **Versão do Biome no lockfile (`32a3b99ff70c:package-lock.json`):** `@biomejs/biome@2.6.8` (`package.json`: `"^2.6.8"`).
- **Scripts de CI (`32a3b99ff70c:package.json`):**
  - `format:check`: `biome format src`
  - `lint:ci`: `biome lint src`
- **Base e Diff:**
  - `git merge-base origin/main 32a3b99ff70c`: `9dbb4445c96c4f2a338180ac75942f8e2f0c5e58` (que era o ponteiro de `origin/main` no início da execução em 2026-12-01; posteriormente `origin/main` avançou via PRs #546, #556, #552, #550, #498, #555, #551, #554 para `057b25f44af78b1f49cee94b430211b9491416a5`).
  - `git diff --stat 9dbb4445c9..32a3b99ff70c`: `137 files changed, 14549 insertions(+), 8177 deletions(-)` (28 commits).
  - `git diff --stat 057b25f44a..32a3b99ff70c` (contra `origin/main` atual): `1633 files changed, 238342 insertions(+), 10166 deletions(-)`.

### Evidências de Gate (blobs exatos LF, equivalência CI)

Extração em diretório temporário isolado via `git -c core.autocrlf=false -c core.eol=lf archive --format=tar ... 32a3b99ff70c src server scripts biome.json biome-plugins .gitignore` + `git init` (conferido `0` arquivos com byte CR em amostra de 20 arquivos `.ts/.tsx`), executada com `biome.exe` `2.6.8` (`D:\Github\Birthub-360-worktrees\onda-020-failopen\node_modules\@biomejs\cli-win32-x64\biome.exe`):

| Verificação | Comando / Escopo | Resultado | Exit |
|---|---|---|---|
| `format:check` (CI) | `biome format src --line-ending=lf` | `Checked 2694 files in 30s. No fixes applied.` | `0` |
| `lint:ci` (CI) | `biome lint src` | `Checked 2694 files in 31s. No fixes applied. Found 1529 warnings. Found 2 infos.` (0 erros) | `0` |
| `format` escopo total `biome.json` (`src/**`, `server/**`, `scripts/**`) | `biome format --line-ending=lf` | `Checked 2826 files in 38s. Found 62 errors.` — exclusivamente em `scripts/**` (`src` e `server` zerados; `scripts` não participa de `npm run format:check`) | `1` |
| `lint` escopo total `biome.json` (`src/**`, `server/**`, `scripts/**`) | `biome lint` | `Checked 2826 files in 4s. Found 24 errors. Found 1637 warnings. Found 62 infos.` — erros mostrados em `scripts/**` (fora de `npm run lint:ci`) | `1` |
| Secret scan | `gitleaks git --redact --log-opts="origin/main..32a3b99ff70c"` (com `origin/main` em `9dbb4445c9`) | `28 commits scanned. scanned ~700814 bytes (700.81 KB) in 2m52s. no leaks found` | `0` |

**Conclusão ONDA-003:** Os gates bloqueantes de CI (`format:check` e `lint:ci` sobre `src/`, além de `gitleaks` sobre os 28 commits do delta) estão **100% verdes** em `32a3b99ff70c`. Como a árvore de CI já está verde, **não foi necessário criar `agente/94-onda003-arvore-verde`**, preservando `onda-003/ci-format-cont-20261129` intacta para submissão ao Agente 09. (Fica apenas registrado como observação não-bloqueante que `scripts/**` possui falhas pré-existentes fora dos scripts de CI.)

---

## 2. Hardening EOL LF + `allow-ghsas` (`RES-045-01`)

- **Branch aditiva:** `agente/94-ci-eol-allowghsas`
- **Base:** `3ac2307523c9bbec2e9261d72c6e430536365f3e` (`onda-036/saneado-candidata-20261129`)
- **Método:** Git plumbing (`git read-tree`, `git hash-object -w --stdin`, `git update-index`, `git write-tree`, `git commit-tree`, `git update-ref`) usando `GIT_INDEX_FILE` temporário fora do repositório.
- **Commits na branch (aditivos, sem reescrita):**
  1. `38b324451132013450e0addb297ad2959625257b` — `ci(security,format): alinhar allow-ghsas (RES-045-01) e fixar EOL LF anti-CRLF`:
     - Removeu os 7 `allow-ghsas` obsoletos informados por `@vito-99` (`GHSA-ggr8-5vv4-36mx`, `GHSA-Q2HR-2G5M-VWHR`, `GHSA-QHR7-859C-M2P7`, `GHSA-6J4F-FJ2G-MC7P`, `GHSA-G57G-F23G-4646`, `GHSA-V53P-9FQP-M79J`, `GHSA-PRGH-XP8R-P3M5`) em `.github/workflows/ci.yml` e `.github/workflows/dependency-review.yml`.
     - Definiu `"lineEnding": "lf"` em `biome.json` (substituindo `"auto"`).
     - Adicionou `* text=auto eol=lf` no topo de `.gitattributes` (recomendação do Agente 09 em `.agents/reviews/09-parecer-RECONCILIACAO-format-020-171-20261201.md`).
  2. `f87e32ecea6927dcbb38d8b6540dc35153cd0448` (**HEAD atual**) — `ci(security): zerar allow-ghsas em paridade com 7fca35c9da (picomatch withdrawn)`:
     - Atualizou `allow-ghsas: ''` em `.github/workflows/ci.yml` e `.github/workflows/dependency-review.yml`, removendo também `GHSA-fc5q-39xc-vjpf, GHSA-FC5Q-39XC-VJPF` (`picomatch <=4.0.7`, **withdrawn upstream em 2026-11-18**), garantindo 100% de paridade com `onda-045/pend178-waivers` (`7fca35c9da`, já APROVADA pelo Agente 09 em `.agents/reviews/09-parecer-ONDA-045-WAIVERS-7fca35c-20261201.md`).

### Diff acumulado (`git diff --stat 3ac2307523..f87e32ecea69`)

```text
 .gitattributes                          |  5 +++++
 .github/workflows/ci.yml                |  6 +++++-
 .github/workflows/dependency-review.yml | 10 +++++++---
 biome.json                              |  2 +-
 4 files changed, 18 insertions(+), 5 deletions(-)
```

### Validações sobre `f87e32ecea6927dcbb38d8b6540dc35153cd0448`

| Gate | Ferramenta / Comando | Resultado |
|---|---|---|
| YAML `.github/workflows/ci.yml` | Python `PyYAML 6.0.3` `yaml.safe_load` sobre `git show f87e32ecea69:.github/workflows/ci.yml` | `YAML OK` (`keys=['name', True, 'permissions', 'concurrency', 'jobs']`), `CR=0` |
| YAML `.github/workflows/dependency-review.yml` | Python `PyYAML 6.0.3` `yaml.safe_load` sobre `git show f87e32ecea69:.github/workflows/dependency-review.yml` | `YAML OK` (`keys=['name', True, 'permissions', 'jobs']`), `CR=0` |
| JSON `biome.json` | Python `json.loads` sobre `git show f87e32ecea69:biome.json` | `JSON OK` (`lineEnding=lf`), `CR=0` |
| `.gitattributes` | Inspeção direta de `git show f87e32ecea69:.gitattributes` | `* text=auto eol=lf` presente, `CR=0` |
| Gitleaks | `gitleaks git --redact --log-opts="3ac2307523..f87e32ecea69" --verbose` | `2 commits scanned. scanned ~2152 bytes (2.15 KB) in 1.81s. no leaks found`, `EXIT_CODE=0` |

---

## 3. Pontos de Atenção para Integração

- Ao integrar `agente/94-ci-eol-allowghsas` (`f87e32ecea69`) com `onda-045/pend178-waivers` (`7fca35c9da`), ambos convergem para `allow-ghsas: ''` em `ci.yml` e `dependency-review.yml` (sem divergência de política de segurança).
- A aplicação de `"lineEnding": "lf"` + `* text=auto eol=lf` impede que checkouts Windows (`core.autocrlf=true`) reintroduzam falsos positivos de CRLF no `npm run format:check`.
