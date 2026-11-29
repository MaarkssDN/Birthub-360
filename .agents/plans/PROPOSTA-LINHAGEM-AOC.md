# PROPOSTA DE LINHAGEM — B360-AI-OPERATIONS-CENTER (AOC)
Data: 2026-11-28/29 · Missão: AOC-PREP-01 (read-only + documentos) · Executor: sessão secundária Devin
Repo: `D:\Github\BIRTHUB-360-AI-OPERATIONS-CENTER` · remoto: `MaarkssDN/BIRTHUB-360-AI-OPERATIONS-CENTER`

## 1. Fato estrutural decisivo

`git merge-base origin/main f56bd6e` → **vazio**. As duas linhagens **não compartilham nenhum commit ancestral** (históricos não relacionados). `origin/main` tem 12 commits (trabalho de autenticação modular, CI, preflight); a linhagem `wave/p0-*` tem 6 commits a partir de `8920fca Initial commit`. Qualquer convergência exige `--allow-unrelated-histories` ou substituição de ref.

## 2. Tabela branch → SHAs → arquivos → sobreposições

| Ref | SHAs exclusivos (base → tip) | Arquivos tocados (resumo) | Sobreposições |
|---|---|---|---|
| `wave/p0-saneamento-auth-preflight` | `f1fd679 → f56bd6e` | 21 arquivos, +1045/−1897: `server.ts` (reescrita), `src/server/auth.ts` (novo, HMAC+RBAC), `src/server/db.ts` (anti-corrupção/quarentena), `src/server/server.security.test.ts` (novo, 207 ln), `src/server/auth.test.ts`, `scripts/issue-token.ts`, `src/shared/contracts.ts`, `src/App.tsx`, `src/mocks/browser.ts`, `package.json`; **remove** `data/b360-aoc-db.json` (1.726 ln) | Base de todas as outras |
| `wave/p0-hardening-audit` | `f56bd6e → e025618 → 71ef2a1` | `e025618`: 5 arq., +499/−18 (`server.ts`, `auth.ts`, `p0.hardening.test.ts` novo 235 ln, `contracts.ts`, `package.json`). `71ef2a1`: 4 arq., +197 (`docs/DECISAO_RELEASE_P0_20261128.md`, `server.ts`, `operationsEngine.ts`, `p0.hardening.test.ts`) | `e025618` é ancestral comum de hardening-audit e verdict-binding; `71ef2a1` e `bf63047` são **implementações paralelas da mesma feature** (veredito↔auditor designado + POST /api/audits) com merge-base `e025618` |
| `wave/p0-verdict-binding` | `f56bd6e → e025618 → bf63047` | `bf63047`: 5 arq., +280/−2 (`server.ts` +114, `operationsEngine.ts` +17, `operationsEngine.test.ts` +10, `p0.hardening.test.ts` +114, `contracts.ts` +27) | Mesmos arquivos de `71ef2a1` (server.ts, engine, teste) **+ contracts.ts e engine.test.ts que 71ef2a1 não toca** — não são equivalentes (`git diff bf63047 71ef2a1` ≠ vazio) |
| `candidata/p0-consolidada` | merge `c2c5811` (pais: `bf63047` + `71ef2a1`) | vs `e025618`: +386/−2 em 6 arquivos. Resolução favoreceu o código de `bf63047` + somou `docs/DECISAO_RELEASE_P0_20261128.md` e +60 ln de testes de `71ef2a1` | **Já é a consolidação das duas frentes** — candidata natural a SHA canônico |
| `origin/main` | história independente (12 commits) | 54 arquivos: auth modular `src/server/auth/*` (11 arquivos), `src/server/app.ts`/`listen.ts`, `src/server/db.ts` (JSON fail-closed), `src/server/preflight/flags.ts`, `src/server/auth/killSwitch.ts` (SqliteKillSwitch), `src/shared/contracts.ts` (`DatabaseState`), `test/fixtures/`, CI workflow própria | **Zero overlap de commits**; overlap de ~30 caminhos de arquivo com a linhagem wave (server.ts, contracts.ts, db.ts, package.json, App.tsx, vite/tsconfig, ci.yml) → conflitos em quase todos |

## 3. Diff auth/RBAC — `origin/main` × `c2c5811`

Duas arquiteturas **incompatíveis** de autenticação/autorização:

| Aspecto | `origin/main` | `c2c5811` (linhagem wave) |
|---|---|---|
| Credencial | **Cookie de sessão** (`sessionCookie.ts`, `SessionStore` memory/sqlite, TTL 8h) | **Token bearer HMAC** (`auth.ts`: `issueToken`/`verifyToken`, jti, `timingSafeEqual`, segredo ≥16 chars, fail-closed 503/401) |
| Papéis | `viewer`/`operator`/`admin` + `ActorKind` humano/orquestrador/runner | `ORQUESTRADOR_HUMANO`/`AGENTE_OPERACIONAL`/`MOTOR_AUTOMACAO`/`SERVICO_IA` + `authorType` |
| Autorização | **Matriz declarativa central** `API_ROUTE_MATRIX` + `assertApiRoutesGuarded`/`assertApiRouteMatrix` (deny-by-default: toda rota /api precisa estar na matriz) | **`requireRole(...)` por rota** no monólito `server.ts` + autorização por objeto (auditor designado = `mission.auditorAgentId`, gates HUMAN_ONLY) |
| Kill switch | `killSwitch.ts` com `SqliteKillSwitch` + middleware `rejectMutationsWhenKilled` | Endpoint `POST /api/governance/kill-switch` (HUMAN_ONLY) persistido no JSON db |
| Revogação | Sessão expira por TTL; store dedicado | `revokeToken(jti)`/`revokeSubject(sub)` com store de revogação persistente (escrita atômica; store corrompido → nega tudo); `POST /api/auth/revoke` HUMAN_ONLY |
| Testes | `requireAuth`, `sessionStore`, `guard`, `api.http`, `flags` (10 arquivos de teste) | `auth.test.ts`, `server.security.test.ts`, `p0.hardening.test.ts` (47 testes no total do pacote) |
| Persistência | `db.ts` JSON fail-closed + quarentena; sem migrations/ | `db.ts` JSON com quarentena anti-corrupção; `migrations/0001..0002.sql` presentes mas **não referenciados pelo runtime** (JSON continua canônico) |

Conclusão do diff: **não existe código de auth compartilhado** — qualquer merge de conteúdo exige reescrever uma das duas implementações. A linhagem wave já foi auditada (T01: APROVADO_COM_RESSALVAS) e homologada com condições (T06); a linhagem main tem 6 falhas ambientais no Windows e features próprias (matriz de rotas, preflight flags, kill switch SQLite) que a wave não possui.

## 4. Testes executados por SHA

| SHA | Resultado | Evidência |
|---|---|---|
| `f56bd6e` | **27/27 pass**, 0 fail | ONDA-005-T05 (worktree wt-ONDA-005-t05, `tsx --test`) |
| `e025618`+`71ef2a1` | **44/44 pass**, `tsc --noEmit` exit 0 | ONDA-005-T01/T05 (worktree birthub-360-aoc-8f724c) |
| `bf63047` | **44/44 pass** | ONDA-005-T05 (worktree wt-ONDA-005-t01) |
| `c2c5811` | **47/47 pass**, `tsc --noEmit` exit 0 | Esta missão: `git archive c2c5811` → `%TEMP%\tmp.3mWfW8blg2`, node_modules replicado (deps idênticas), `npm test` + `npx tsc --noEmit` |
| `origin/main` (`18b2065`) | **82 testes: 76 pass / 6 fail** — todas ambientais Windows: 5× `EPERM: fsync` (`db.ts:112`, limitação fsync do Node no Windows) + 1× `ENOENT scandir 'C:\proc\self\fd'` (path Linux-only em `app.test.ts:60`). Esperado passar em CI Linux. | Esta missão: `git archive origin/main` → `%TEMP%\tmp.aWiN6DLEzT`, `npm ci`, `npm test` |

Nota: a contagem "53 testes" não é reproduzível em nenhum SHA — baseline oficial retificado: 27/44/44/47.

## 5. Opções de merge (comandos exatos e riscos)

### Opção 1 — RECOMENDADA: "ours-merge" unifica históricos sem tocar a árvore homologada

```bash
cd D:/Github/BIRTHUB-360-AI-OPERATIONS-CENTER
git checkout -b release/p0-canonica c2c5811          # worktree exclusiva wt-AOC-release
git merge -s ours --allow-unrelated-histories origin/main -m "merge: unifica linhagem main legada ao P0 consolidado (árvore = c2c5811)"
# validar: git diff c2c5811 HEAD  → deve ser VAZIO
npm test                                             # deve seguir 47/47
# promoção (requer autorização humana + reauditoria 09-Silas do merge commit):
git push origin release/p0-canonica
git push origin release/p0-canonica:main             # fast-forward se main aceitar; senão PR
```

- **Prós**: preserva 100% da árvore auditada/homologada (47/47, tsc limpo); unifica os dois históricos num único DAG; `origin/main` vira ancestral (nada se perde); reversível.
- **Contras/riscos**: baixa — código do main (auth modular, matriz de rotas, preflight flags, kill switch SQLite, 82 testes, CI própria) fica como legado não integrado; se alguma feature for necessária, exige port manual posterior. O merge commit em si deve ser auditado (trivial: diff vazio vs c2c5811).
- **Pré-requisitos**: autorização humana de merge; reauditoria 09-Silas do merge commit; push somente com autorização.

### Opção 2 — Merge de conteúdo real (`--allow-unrelated-histories` com resolução manual)

```bash
git checkout -b integracao/main-x-p0 c2c5811
git merge --allow-unrelated-histories origin/main
# resolver ~30 arquivos em conflito: server.ts, src/server/db.ts, src/shared/contracts.ts,
# package.json, src/App.tsx, vite.config.ts, tsconfig.json, .github/workflows/ci.yml, AGENTS.md...
```

- **Prós**: teoricamente une as duas implementações.
- **Contras/riscos**: **altíssimo** — auth por cookie×token, RBAC por matriz×requireRole, schemas `DatabaseState`×`B360DatabaseState`, db.ts e contracts.ts divergentes em ~650 linhas; semanas de retrabalho; regressão quase certa nos 47 testes; viola simplicidade (P2) e altera código já homologado.
- **Veredito**: não recomendado salvo decisão humana explícita de reescrever a auth do AOC.

### Opção 3 — Duas linhagens permanentes (main legado + nova linha canônica)

```bash
git push origin c2c5811:refs/heads/p0-canonica       # publica a candidata
git push origin --delete main                        # OU: git branch -m main legacy/main (local)
git push origin p0-canonica:refs/heads/main          # promove (exige delete prévio ou force — PROIBIDO sem autorização)
```

- **Prós**: simples, sem merge; a linhagem wave vira main de fato.
- **Contras/riscos**: reescrita de ref pública (delete/force) — **operação destrutiva que exige autorização expressa do Orquestrador Humano**; issues/PRs (#1, #7, #9, #10) ficam desvinculadas da nova main; CI e proteções de branch precisam reconfiguração; histórico fica bifurcado para sempre.
- **Veredito**: fallback se a Opção 1 for rejeitada; nunca executar sem deliberação humana.

## 6. Recomendação

**Opção 1.** `c2c5811` já é a consolidação das duas frentes `wave/p0-*` (resolve a ambiguidade de SHA apontada em ONDA-005-T03/T06/T08), tem 47/47 testes + tsc limpo nesta sessão, e o ours-merge preserva a árvore homologada bit a bit enquanto unifica o DAG com `origin/main`. As features exclusivas do main (matriz de rotas, preflight flags, kill switch SQLite) devem ser registradas como backlog de port — não como bloqueio do SHA canônico.

## 7. Pendências para o orquestrador

1. Decisão humana: autorizar Opção 1 (ou escolher alternativa).
2. Após merge: reauditoria 09-Silas do merge commit + reexecução dos 47 testes no SHA resultante.
3. Retificar baseline "53 testes" → 27/44/44/47.
4. Registrar dívida: revocation store síncrono sem pruning (T01); `migrations/*.sql` não referenciados pelo runtime; arquivo `?? nul` na raiz; e-mail pessoal em `migrations/0002_seed_governance_and_indexes.sql` (LGPD).
5. Worktrees de evidência (`wt-ONDA-005-t01`, `wt-ONDA-005-t05`, `birthub-360-aoc-8f724c`) e dirs `%TEMP%\tmp.*` podem ser removidos após aceite.
