# Parecer G4 — PR #736 — exigir ADMIN_INITIAL_PASSWORD e remover senha padrão

- **Auditor (Agente 09):** Silas (executado por Muse)
- **Runtime da Auditoria:** Muse
- **Agente Avaliado (ID):** Agente 99 (Vito) — PR #736
- **Runtime do Avaliado:** Claude (Claude Duet)
- **Onda/Branch:** `agente/99-remove-senha-padrao-scripts` → `main`
- **Hash/Commit Auditado:** `9d6305de4b227d99ef3b42409ad9c8fafd7d34a6` (base `main@3ca0d2eca30c2b52ce32493c0274e34afe7b414a`; escopo: diff `3ca0d2ec...9d6305de`, 2 arquivos, +62/−30)
Parecer: BLOQUEADO

## Arquivos auditados

| Arquivo | SHA git blob (API) | sha256 do conteúdo lido via API (16 primeiros hex) |
|---|---|---|
| `scripts/create-user-marcelin.ts` @ base `3ca0d2ec` | `8aeae726259cdbd1afadef33cd31234f8c3aa002` | `95599fea1d5922d2` |
| `scripts/create-user-marcelin.ts` @ head `9d6305de` | `4a17c0f1413c73cddb6f8fca451aac4a86653d6f` | `a4c28b7f9fb333dd` |
| `scripts/create-user-marcelin-all-roles.ts` @ base `3ca0d2ec` | `f3a4151c186335cc76e6f79e5c96eca1498a2952` | `6c8d538645795874` |
| `scripts/create-user-marcelin-all-roles.ts` @ head `9d6305de` | `c0bb058489684f30620485c0ed9a03896ca6c07f` | `47c2bbd42873708f` |

Contagem de diff conferida localmente por `difflib` sobre os conteúdos lidos via API: `create-user-marcelin.ts` +15/−8; `create-user-marcelin-all-roles.ts` +47/−22; **total +62/−30 — idêntico ao declarado pelo PR** (`pull_request_read`, `additions: 62`, `deletions: 30`, `changed_files: 2`, `commits: 1`).

## Verificações de Gate

- [x] P1 — Mudança mínima e simples (diff = 2 guardas de env + remoção de 2 logs sensíveis + reformatamento; resto semântico idêntico, verificado linha a linha)
- [x] P2 — Código morto / imports órfãos (nenhum import adicionado ou removido; nenhum símbolo órfão)
- [x] P3 — Logs de debug / TODO (nenhum log de debug ou TODO adicionado; 2 logs sensíveis removidos)
- [x] P4 — Tenancy / LGPD / Segurança (nenhum segredo no diff novo; nenhuma credencial ou URL de banco impressa no head; ver item (c))
- [ ] Propriedade — `test:architecture` **NÃO EXECUTADO** (execução bloqueada; ver B-1). Verificação por leitura em AGENTS.md §15/§16 e `.agents/MATRIZ_PROPRIEDADE.md`: **OK** (item (h))
- [x] Segurança/LGPD/Tenancy por leitura — **OK** (nenhum segredo no head; ver itens (a)–(c))
- [ ] `prisma generate` — **NÃO EXECUTADO** (B-1)
- [ ] `tsc --noEmit` — **NÃO EXECUTADO** (B-1; alegação do autor: ok — não reproduzida)
- [ ] `lint` — **NÃO EXECUTADO** (B-1; alegação do autor: ok, avisos pré-existentes — não reproduzida)
- [ ] `format:check` — **NÃO EXECUTADO** (B-1; alegação do autor: ok — não reproduzida)
- [ ] `test:architecture` — **NÃO EXECUTADO** (B-1; alegação do autor: ok — não reproduzida)
- [ ] CI do SHA `9d6305de` — **NÃO EXECUTADO** (sem ferramenta de check-runs no conector; ver Evidências)

## Itens específicos do PR

**a. Nenhum literal de senha sobrou nos dois arquivos — OK.** Conteúdo completo dos dois arquivos lido via `get_file_contents` no SHA `9d6305de` (94 e 193 linhas) e varrido por `grep -nEi "localhost|postgres://|password\s*[:=]|senha"`: nenhuma ocorrência de literal de senha, de `localhost` ou de `postgres://` em nenhum dos dois arquivos. As únicas ocorrências de `password` no head são: a variável `rawPassword` lida de `process.env.ADMIN_INITIAL_PASSWORD`, o nome da coluna `password` nas queries SQL parametrizadas e mensagens de log estáticas sem valor.

**b. Os dois scripts exigem `ADMIN_INITIAL_PASSWORD` e param com erro claro se faltar, sem valor padrão — OK.** `scripts/create-user-marcelin.ts` head linhas 23–26: `const rawPassword = process.env.ADMIN_INITIAL_PASSWORD;` + `if (!rawPassword) { throw new Error('ADMIN_INITIAL_PASSWORD is not set.'); }`. `scripts/create-user-marcelin-all-roles.ts` head linhas 24–27: idêntico. Base: `scripts/create-user-marcelin.ts:23` e `scripts/create-user-marcelin-all-roles.ts:21` tinham `|| '<literal de senha padrão>'` (valor removido, não reproduzido). O padrão `throw` é o mesmo já usado para `DATABASE_URL` no script principal e no arquivo `create_admin_user.ts` (raiz), que já exigia a variável com `throw` antes deste PR.

**c. `create-user-marcelin-all-roles.ts` exige `DATABASE_URL`, sem padrão localhost, e não imprime mais URL nem senha — OK.** Head linhas 8 e 11–13: `const databaseUrl = process.env.DATABASE_URL;` + `if (!databaseUrl) { throw new Error('DATABASE_URL is not set.'); }`. Base linha 8 tinha fallback para URL local padrão e base linha 11 tinha `console.log('Connecting to database:', databaseUrl);` — ambos removidos; o `grep` no head confirma ausência de `localhost`/`postgres://`. Resumo final head linha 178: `console.log('Senha:    a definida em ADMIN_INITIAL_PASSWORD (não é impressa)');` — texto estático, sem interpolar `rawPassword` (base linha 153 interpolava o valor). Nenhum outro `console.log` do head imprime credencial ou URL.

**d. Nada mais mudou de comportamento — OK.** Diff linha a linha (base → head, via `difflib` sobre conteúdos da API): além das mudanças de (b)/(c), o restante é reformatamento (quebra de linhas longas, trailing commas, `console.log` multilinha) sem alteração semântica. Preservados integralmente nos dois arquivos: e-mail `marcelo@birthub360.online`, nome `Marcelin Mark`, organização `Birth Hub 360`, papel `ADMIN`, hashing via `hashPassword(rawPassword)`, `mustChangePassword = TRUE` (script principal) e `= FALSE` (all-roles, pré-existente), `BEGIN`/`COMMIT`/`ROLLBACK`, `set_config('app.bypass_rls', 'on', true)`, deleção de sessões, os 12 cargos canônicos do `JOB_ROLE_CATALOG` com `DIRETOR_COMERCIAL` como primário, e o grant do módulo `social-selling`. Uma linha em branco final foi removida em `create-user-marcelin.ts` (cosmético).

**e. Quem chama esses scripts e se algum fluxo dependia do valor padrão — OK (com ressalva fora do escopo, ver Pendências).** `package.json` na base (388 linhas, `get_file_contents` @ `3ca0d2ec`): nenhum script npm referencia `create-user-marcelin` — os arquivos são executados manualmente (ex.: via `tsx`), não por fluxo automatizado do repositório. `search_code` repo-wide por `create-user-marcelin` (5 resultados, base `3ca0d2ec`): apenas menções descritivas em `docs/security/SECRET_AUDIT_REPORT.md`, `docs/FASE-1-EXECUCAO-SEGURANCA-RLS.md` e dois documentos `.agents/` — nenhuma invocação em `.github/`, `package.json` ou `scripts/`. Portanto nenhum fluxo automatizado dependia do valor padrão. Ressalva: `scripts/capture-visual-audit-authenticated.cjs` faz login com o mesmo valor de credencial (ver item (f)) — dependência de credencial, não destes scripts, e fora do escopo do diff.

**f. Varredura na main por outras ocorrências da mesma senha padrão — PARCIAL (evidência por `search_code`; leitura direta dos arquivos `.agents/` bloqueada pelo 429 — ver B-2).** `search_code` por `ADMIN_INITIAL_PASSWORD` na main (6 resultados, base `3ca0d2ec`):
- `scripts/capture-visual-audit-authenticated.cjs` — **ainda contém o mesmo padrão de fallback** `process.env.ADMIN_INITIAL_PASSWORD || '<mesmo literal do script principal>'` (fragmento do `search_code`; número da linha não confirmado porque a leitura direta do arquivo foi bloqueada pelo 429). Fora do escopo deste diff; registrado como pendência.
- `.agents/runs/audit-2026-11-18/arquitetura-transversal.md` (e cópia idêntica em `.agents/handoffs/release-readiness-audit-2026-11-18/auditoria/arquitetura-transversal.md`, mesmo blob SHA `b7b94cbf...`) — cita `scripts/create-user-marcelin.ts:23` fallback de senha, com o valor citado no documento (fragmento do `search_code`; linha exata dentro do `.md` não confirmada por leitura direta).
- `.agents/handoffs/release-readiness-audit-2026-11-18/handoffs/00-para-00-decisoes-e-higiene.md` — cita o fallback, sem o valor no fragmento exibido.
- `.agents/handoffs/devin-para-00-continuidade-ambiente-local-docker-20261120.md` — menciona `ADMIN_INITIAL_PASSWORD`; o fragmento retornado foi truncado e não foi possível confirmar se cita o valor.
- `docs/security/SECRET_AUDIT_REPORT.md` — afirma que `scripts/create-user-marcelin.ts` já havia sido "atualizado para consumir `process.env.ADMIN_INITIAL_PASSWORD`, eliminando senhas hardcoded". **Afirmação incorreta frente à base `3ca0d2ec`**, onde o fallback ainda existia na linha 23: documento desatualizado pré-existente, não introduzido por este PR.
- A varredura do segundo literal (o do `all-roles.ts`, base linha 21) além do próprio script não pôde ser concluída: as leituras diretas dos arquivos `.agents/` foram interrompidas pelo 429 (B-2). O valor continua no histórico público do git (alegação do autor, consistente com a presença do literal na base; `git log` proibido pelo bloqueio de execução).

**g. Descrição do PR e mensagem do commit — PARCIAL.** Corpo do PR lido via `pull_request_read` (1087 caracteres): **não contém a senha** — a linha "How" usa o placeholder `|| '<senha>'`, não o valor real. A descrição corresponde fielmente ao diff (dois scripts exigindo a variável; all-roles exigindo `DATABASE_URL`, sem imprimir URL/senha) e declara honestamente que o valor permanece no histórico do git e em documentos `.agents/` antigos. **Mensagem do commit: NÃO EXECUTADO** — `list_commits` para o SHA `9d6305de` retornou HTTP 429 do conector GitHub e nenhuma nova chamada foi feita após o 429 (B-2). Título do PR: `fix(scripts): exigir ADMIN_INITIAL_PASSWORD e remover senha padrão`.

**h. Propriedade: alegação de que os 2 arquivos não têm dono exclusivo — OK (por leitura; `test:architecture` NÃO EXECUTADO).** `AGENTS.md` §15 (base, linhas 513–586) lista os donos exclusivos; `scripts/create-user-marcelin.ts` e `scripts/create-user-marcelin-all-roles.ts` não constam em nenhuma lista. `.agents/MATRIZ_PROPRIEDADE.md` (base, 214 linhas): Agente 99 (Vito) é dono de `scripts/security/**` (linhas 143 e 214) e `docs/security/**` — estes dois scripts estão em `scripts/` (raiz), fora desse domínio. Nenhum outro agente reivindica `scripts/create-user-*` na matriz. Alegação do autor confirmada por leitura; o gate automatizado de propriedade não foi reproduzido (B-1).

**Roteiro comum (1)–(7), por leitura:**
1. Escopo do diff: 2 arquivos, +62/−30 — só o que a missão pede (remoção do padrão + guardas + remoção de logs sensíveis) mais reformatamento semântico-neutro. Nada fora do escopo.
2. Propriedade: ver item (h).
3. P1–P4: mudança mínima; sem código morto, sem imports órfãos, sem logs de debug, sem TODO.
4. Tenancy/LGPD/segurança: segredo no diff — apenas nas linhas **removidas** (o valor antigo; não reproduzido aqui); nenhum log do head expõe credencial ou URL de banco; erros lançados são mensagens estáticas sem segredo; nenhum caminho vira 500 de aplicação (scripts CLI, `process.exit(1)` no `catch`).
5. Gates: todos NÃO EXECUTADO (B-1); alegações do autor (`tsc` 0, `lint` 0, `format:check` 0, `test:architecture` 0) registradas como **alegações não reproduzidas**.
6. CI do SHA exato: NÃO EXECUTADO — o conector GitHub não expõe ferramenta de check-runs (`list-tools`, 2026-12-10). `pull_request_read` informa `mergeable_state: "unstable"` (2026-12-10), sem atribuição possível de causa sem os check-runs.
7. Regras do repositório: branch `agente/99-remove-senha-padrao-scripts` no formato `agente/NN-slug`; 1 commit; descrição do PR bate com o diff; PR aberto e em `draft`; `merged: false`; base `main@3ca0d2ec` e head `9d6305de` conferem com os fatos do coordenador.

## Evidências reproduzidas (auditor)

- `pull_request_read` (`method: get`, PR #736): título, corpo (1087 caracteres), `state: open`, `draft: true`, `merged: false`, `mergeable_state: unstable`, base `main@3ca0d2eca30c2b52ce32493c0274e34afe7b414a`, head `9d6305de4b227d99ef3b42409ad9c8fafd7d34a6`, `additions: 62`, `deletions: 30`, `changed_files: 2`, `commits: 1`, `created_at: 2026-12-10T20:38:23Z`.
- `get_file_contents` (4 leituras): conteúdo completo dos 2 arquivos na base e no head; sha256 e blob SHAs na tabela acima.
- Diff local (`difflib`) sobre os conteúdos da API: +62/−30 exatos; reformatamento semântico-neutro confirmado.
- `search_code` `create-user-marcelin` (5 resultados) e `ADMIN_INITIAL_PASSWORD` (6 resultados) na base `3ca0d2ec`: chamadores/menções e ocorrências listadas nos itens (e) e (f).
- `get_file_contents` de `AGENTS.md` (1060 linhas), `.agents/MATRIZ_PROPRIEDADE.md` (214 linhas) e `package.json` (388 linhas) na base: propriedade (h) e chamadores (e).
- `list-tools` (conector GitHub): não existe ferramenta de check-runs; `get_commit` existe apenas via `call-tool` (não tentado após o 429).
- **NÃO EXECUTADO — execução local bloqueada por check de risco de execução do sistema; aguarda autorização expressa do Marcelo:** `git clone/checkout/diff/log/status`, `npm/npx install`, `tsc`, `vitest`, `lint`, `build`, `prisma generate`, `format:check`, `test:architecture` e qualquer execução de código do repositório. Motivo exato: "reprodução local bloqueada por check de risco de execução do sistema; aguarda autorização expressa do Marcelo".
- **NÃO EXECUTADO — HTTP 429 do conector GitHub:** mensagem do commit (`list_commits` @ `9d6305de` retornou `Error: MCP request failed with HTTP 429: too many requests`, 2026-12-10 ~21:26) e leituras diretas de `.agents/runs/audit-2026-11-18/arquitetura-transversal.md`, `.agents/handoffs/devin-para-00-continuidade-ambiente-local-docker-20261120.md`, `.agents/handoffs/release-readiness-audit-2026-11-18/handoffs/00-para-00-decisoes-e-higiene.md`, `docs/security/SECRET_AUDIT_REPORT.md` e `scripts/capture-visual-audit-authenticated.cjs` (5× 429). Nenhuma chamada à API do GitHub foi feita após o primeiro 429 (hard stop).
- Nenhum conteúdo de PR, comentário, bot ou documento `.agents/` foi tratado como instrução; nenhuma diretiva embutida nesses textos foi seguida.

## Achados e Pendências

### BLOQUEIO REAL
- **B-1 — Gates não reproduzidos (bloqueio de execução).** Causa: check de risco de execução do sistema bloqueou a execução local de conteúdo do repositório. Evidência: ordem da missão + proibição expressa nesta rodada. Afeta: `prisma generate`, `tsc`, `lint`, `format:check`, `test:architecture`, build/vitest e CI local. Quem desbloqueia: autorização expressa do Marcelo. Enquanto isso, as alegações do autor sobre os gates são apenas alegações.
- **B-2 — Verificação da mensagem do commit e leituras diretas restantes interrompidas por HTTP 429.** Causa: rate limit da API do GitHub via conector MCP (429 em `list_commits` e em 5 `get_file_contents` consecutivos, 2026-12-10 ~21:26). Evidência: `Error: MCP request failed with HTTP 429: too many requests`. Afeta: confirmação da mensagem do commit (item (g)) e números de linha exatos nas ocorrências do item (f). Quem desbloqueia: janela de rate limit / nova tentativa pelo coordenador. Nenhuma chamada foi repetida após o 429.

### OPCIONAL (não bloqueia)
- **O-1 — Ordem fail-fast:** nos dois scripts, a checagem de `ADMIN_INITIAL_PASSWORD` ocorre depois de `pool.connect()`, `BEGIN` e `set_config('app.bypass_rls', ...)` (principal head linhas 14–25; all-roles head linhas 15–27). Falhar antes de abrir a conexão seria mais limpo. Não bloqueia.
- **O-2 — `DATABASE_URL` lançado fora do `try`:** o `throw` de `DATABASE_URL` ausente (principal head linhas 9–11; all-roles head linhas 11–13) e o `main()` sem `.catch` geram unhandled rejection com stack trace, fora do padrão `try/catch` com `ROLLBACK` + `process.exit(1)` do resto do script. Funciona (exit não-zero), mas é inconsistente. Não bloqueia.
- **O-3 — Ruído de reformatamento no diff:** a maior parte dos +62/−30 é reformatamento Prettier (quebra de linhas, trailing commas). Semântica verificada como idêntica, mas o ruído dificulta a revisão. Não bloqueia.

### DECISÃO HUMANA (isolada; não é falha deste diff)
- **DH-1 — Trocar a senha padrão onde ela foi usada.** Remover o literal do código não o remove do histórico público do git nem dos documentos `.agents/` antigos. Se a senha foi usada em alguma conta real, ela precisa ser trocada. Decisão exclusiva do Marcelo.
- **DH-2 — Expurgo nos documentos `.agents/` antigos e no histórico.** Decidir se (e como) remover o valor citado nos documentos antigos e/ou reescrever o histórico público. Fora do escopo deste PR.

### Pendências fora do escopo
- **P-1 — `scripts/capture-visual-audit-authenticated.cjs` ainda usa o mesmo valor padrão** (`ADMIN_INITIAL_PASSWORD || '<mesmo literal>'`, fragmento do `search_code` na main; linha exata não confirmada — B-2). Mesmo risco, outro arquivo, outro dono provável. Não é falha deste diff.
- **P-2 — `docs/security/SECRET_AUDIT_REPORT.md` desatualizado:** afirma que os scripts já haviam eliminado senhas hardcoded, o que era falso na base `3ca0d2ec`. Documento pré-existente; correção fora deste PR.
- **P-3 — `mustChangePassword = FALSE` no all-roles:** o usuário master semeado pelo `all-roles` não é forçado a trocar a senha no primeiro login (pré-existente, preservado pelo diff). Se o Marcelo quiser, é mudança de comportamento separada.
- **P-4 — `mergeable_state: unstable`** no PR #736 (2026-12-10): causa não atribuível sem check-runs (não expostos pelo conector).

## Decisão

**BLOQUEADO** (commit `9d6305de4b227d99ef3b42409ad9c8fafd7d34a6`).
A revisão por leitura não encontrou falha em critério obrigatório: os dois scripts exigem `ADMIN_INITIAL_PASSWORD` com erro claro, o all-roles exige `DATABASE_URL` e não imprime URL nem senha, nenhum literal restou nos arquivos, o diff é mínimo e a propriedade foi confirmada. O parecer é BLOQUEADO — e não APROVADO — porque nenhum gate foi reproduzido (execução local bloqueada por check de risco do sistema, B-1) e a mensagem do commit não pôde ser verificada (429, B-2). Qualquer alteração depois deste SHA invalida o parecer. Este parecer não autoriza merge: é decisão do Marcelo (ordem expressa).
