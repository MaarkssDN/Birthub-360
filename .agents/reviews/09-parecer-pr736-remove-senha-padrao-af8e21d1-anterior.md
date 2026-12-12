Auditor (Agente 09): Silas (executado por Muse)
Runtime da Auditoria: Muse
Agente Avaliado (ID): Agente 99 (Vito) — PR #736
Runtime do Avaliado: Claude (Claude Duet)
Onda/Branch: agente/99-remove-senha-padrao-scripts → main
Hash/Commit Auditado: af8e21d144749b2dff053bd1893e55277eed757b (base main@3ca0d2eca30c2b52ce32493c0274e34afe7b414a; escopo: git diff 3ca0d2ec...af8e21d1, 5 arquivos, +78/−33)
Parecer: APROVADO

# Parecer G4 — PR #736 — Remoção da senha padrão dos scripts de criação de usuário

## Método e limite desta auditoria (ler antes do veredito)

Esta rodada repetiu o bloqueio da rodada anterior, de forma parcial:

- Clone público do repositório: FUNCIONOU (1 tentativa, `git clone --filter=blob:none --no-checkout https://github.com/MaarkssDN/Birthub-360.git`, concluído em ~10 s).
- Fetch do SHA auditado: FUNCIONOU (1 tentativa; `git fetch origin af8e21d1...`, `git rev-parse` confirmou `af8e21d144749b2dff053bd1893e55277eed757b`; `git log` mostrou `af8e21d14` e `9d6305de4` sobre a base `3ca0d2eca`).
- Checkout do SHA e execução de qualquer conteúdo do repositório (gates locais): BLOQUEADO por check de risco de execução do sistema, comunicado após o fetch. O aviso proíbe rodar, clonar adicionalmente, fazer checkout, extrair, aplicar, instalar, construir, testar, importar, carregar ou originar o conteúdo, e proíbe comandos git/package-manager dentro dele, inclusive `status`, `diff` e `log`. Não houve nova tentativa (a missão proíbe retentar às cegas).
- Auditoria executada pela via autorizada de fallback: leitura via API do GitHub (conector GitHub, `call-read-tool`), com o diff completo, o conteúdo integral dos 5 arquivos no SHA exato, os check-runs de CI do head, a matriz de propriedade, o `AGENTS.md`, o `package.json`, os workflows de CI e as varreduras de código. Nenhum 429 ocorreu nesta rodada.

Consequência: os 5 gates locais constam NÃO EXECUTADO (motivo acima), mas os mesmos gates foram executados pelo CI no SHA exato — ver "Verificações de Gate". As alegações locais do autor (tsc 0, lint 0, format:check ok, test:architecture ok) NÃO foram tomadas como fato; foram corroboradas por evidência independente (job `application gate` do GitHub Actions no head `af8e21d1`, run 48655648507), conforme detalhado abaixo. Nada neste parecer reproduz senhas, tokens, chaves ou dados pessoais — os valores antigos são referidos apenas como "valor literal" e pelo arquivo:linha onde foram removidos.

## Arquivos auditados (sha256, 16 primeiros hex)

Conteúdo integral lido via `get_file_contents` no SHA `af8e21d1`; sha256 calculado sobre os bytes exatos devolvidos pela API:

| Arquivo | sha256 (16 hex) | Linhas |
|---|---|---|
| `scripts/create-user-marcelin.ts` | `a4c28b7f9fb333dd` | 95 |
| `scripts/create-user-marcelin-all-roles.ts` | `47c2bbd42873708f` | 194 |
| `scripts/capture-visual-audit-authenticated.cjs` | `0c180fbd7393ddb6` | 187 |
| `create-auth.ts` (raiz) | `6c80455de0ea1d7c` | 58 |
| `recreate-account.ts` (raiz) | `2a626f77a1e0f778` | 54 |

Diff verificado via `pull_request_read get_diff` (12.017 caracteres): exatamente os 5 arquivos acima, +78/−33, 2 commits. Commits conferidos via `get_commits`: `9d6305de4b227d99ef3b42409ad9c8fafd7d34a6` (2026-12-10T20:38:14Z) e `af8e21d144749b2dff053bd1893e55277eed757b` (2026-12-10T21:49:18Z), ambos com `Co-Authored-By: Claude Opus 5.5`. PR conferido via `get`: open, draft, `mergeable_state: clean`, head `agente/99-remove-senha-padrao-scripts @ af8e21d1`, base `main @ 3ca0d2ec`, 2 commits, 5 arquivos. Branch no formato `agente/99-<slug>`; `validate-agent-rules` verde no CI.

## Verificações de Gate

### Gates locais — NÃO EXECUTADO (bloqueio do sistema)

| Gate (roteiro item 5) | Resultado | Motivo |
|---|---|---|
| `npx prisma generate` | NÃO EXECUTADO | Check de risco de execução do sistema bloqueou checkout e execução de conteúdo do repo (ver "Método e limite"). |
| `NODE_OPTIONS=--max-old-space-size=6144 npx tsc --noEmit` | NÃO EXECUTADO | Idem. |
| `npm run lint` | NÃO EXECUTADO | Idem. |
| `npm run format:check` | NÃO EXECUTADO | Idem. |
| `npm run test:architecture` | NÃO EXECUTADO | Idem. |

### Evidência substituta: CI no SHA exato (recuperada pelo auditor, não alegada pelo autor)

`pull_request_read get_check_runs` (PR #736, head `af8e21d1`): **22 check-runs, 19 success, 3 skipped, 0 failed**. Todos concluídos entre 2026-12-10T21:49:27Z e 22:34:25Z. Nenhuma falha — portanto não há falha a atribuir ao diff nem a comparar com o CI da base `3ca0d2ec` (comparação dispensada por ausência de falha).

O job `Central Birth Hub 360 / application gate` (run 48655648507, `success`) executa, no SHA exato, os mesmos gates do roteiro — confirmado pela leitura de `.github/workflows/ci.yml` no SHA `af8e21d1` (linhas 200–235):

| Gate do roteiro | Comando executado pelo CI no SHA exato | Resultado |
|---|---|---|
| `prisma generate` | `npx prisma generate` (ci.yml:200–201) | success (dentro do job) |
| `lint` | `npm run lint:ci` (ci.yml:203–204) — **idêntico** a `npm run lint`: ambos são `biome lint src` (`package.json`) | success |
| `format:check` | `npm run format:check` (ci.yml:206–211) | success |
| `tsc --noEmit` | `npm run typecheck` (ci.yml:227–228) = `tsc --noEmit` (com 8192 MB; o roteiro pede 6144 MB — mesmo check, mais memória) | success |
| `test:architecture` | `npm run test:architecture` (ci.yml:234–235), que inclui `verify:ownership` | success |
| — | `npm run verify:governance-reviews` (ci.yml:231–232), `test:unit`, `test:integration`, `verify:rls-coverage`, `verify:openapi-drift` | success (dentro do job) |

Outros check-runs no head (todos `success`, salvo indicação): `build`, SonarCloud Code Analysis, CodeQL, CodeQL/python, Visual Regression Gate, Trivy, `Central Birth Hub 360 / trivy scan`, SonarQube, Dependency Review, `Central Birth Hub 360 / dependency review`, RLS — cobertura de Row Level Security (bloqueante), SBOM — CycloneDX, Semgrep SAST, `Central Birth Hub 360 / secret scan`, Detectar escopo visual, `validate-agent-rules`, Trivy — gate. Skipped (3): Visual Regression, Gerar baselines visuais Linux (manual), Trivy semanal (não bloqueante). `secret scan` verde é evidência adicional de que nenhum segredo foi introduzido pelo diff.

Ressalva de método: `format:check` é `biome format src` — cobre só `src/`, não os arquivos tocados (`scripts/`, raiz). A alegação "format:check ok" do autor, portanto, não cobre a formatação dos 5 arquivos; as mudanças de formatação do diff (vírgulas finais, quebra de linha, padrão Biome) foram conferidas por leitura e não alteram comportamento (ver item d). Nenhum gate local foi executado por este auditor; a lacuna residual é a reprodução local, que depende de autorização expressa do Marcelo para executar conteúdo do repo localmente (ver "Achados e Pendências").

## Itens específicos do PR

a. **Nenhum literal de senha nos cinco arquivos — CONFIRMADO.** Varredura do conteúdo integral dos 5 arquivos no SHA `af8e21d1`: zero ocorrências dos dois valores literais removidos (o valor numérico de 8 dígitos e o valor alfanumérico antigo do `all-roles`), zero linhas com fallback `|| '<literal>'`, zero atribuições literais a variáveis de senha. As remoções constam no diff: `scripts/create-user-marcelin.ts` (linha removida do fallback), `scripts/create-user-marcelin-all-roles.ts` (idem), `scripts/capture-visual-audit-authenticated.cjs` (idem), `create-auth.ts` (senha fixa direta no `signUpEmail`), `recreate-account.ts` (senha fixa direta no `hashPassword`).

b. **Exigência de `ADMIN_INITIAL_PASSWORD` com erro claro — CONFIRMADO nos 5 arquivos.**
   - `scripts/create-user-marcelin.ts:23–26` e `scripts/create-user-marcelin-all-roles.ts:24–27`: leitura da variável seguida de `throw new Error('ADMIN_INITIAL_PASSWORD is not set.')` dentro do `try`; o `catch` faz `ROLLBACK` e `process.exit(1)`. Sem valor padrão.
   - `create-auth.ts:9–13` e `recreate-account.ts:10–14`: leitura seguida de `console.error('Defina ADMIN_INITIAL_PASSWORD antes de rodar este script.')` + `process.exit(1)`, **antes** de `pool.connect()`. Sem valor padrão.
   - `scripts/capture-visual-audit-authenticated.cjs:72–75`: leitura seguida de `throw new Error('Defina ADMIN_INITIAL_PASSWORD para fazer o login da captura.')` dentro do `try` externo (linhas 70–...). O `throw` cai no `catch` externo, que registra o erro, e o `finally` fecha o navegador (`await browser.close()`). Depois disso o script só grava o `summary.json` com `results` vazio (0 sucessos) e encerra — **a captura não segue sem login**. Confirmado pela leitura integral do arquivo (187 linhas). Observação pré-existente, fora do escopo: o `try/catch` interno do login (linhas ~88–98) engole falha de login e o script passa a capturar telas que redirecionam para `/login`; esse comportamento já existia na base e não foi introduzido por este diff (ver O-02).

c. **`all-roles.ts` exige `DATABASE_URL`, sem padrão localhost, sem imprimir URL nem senha — CONFIRMADO.** `scripts/create-user-marcelin-all-roles.ts:8–13`: `const databaseUrl = process.env.DATABASE_URL;` seguido de `throw new Error('DATABASE_URL is not set.')`; removidos o padrão `postgresql://postgres@localhost:5434/prospectordb` e o `console.log('Connecting to database:', databaseUrl)`. Linha de resumo (178): `Senha:    a definida em ADMIN_INITIAL_PASSWORD (não é impressa)` — a senha não é mais impressa. Nenhum outro `console.log` do arquivo imprime senha ou URL (conferido por leitura integral).

d. **Nada mais mudou de comportamento — CONFIRMADO.** E-mail (`marcelo@birthub360.online`), nome (`Marcelin Mark`), organização (`Birth Hub 360`), papéis (ADMIN; 12 cargos canônicos com `DIRETOR_COMERCIAL` como primário; módulo `social-selling`; `mustChangePassword` TRUE no script simples e FALSE no `all-roles`, como na base) e hashing (`hashPassword` do `better-auth/crypto` sobre a variável de ambiente) estão intactos no diff e nos arquivos finais. As demais alterações do diff são só formatação (vírgulas finais e quebra de linha, padrão Biome) e, no `create-user-marcelin.ts`, a quebra de linha do `console.log` final. Nenhum `import` órfão, código morto, log de debug ou TODO introduzido.

e. **Quem chama esses scripts — CONFIRMADO: ninguém, por código.** `package.json` no SHA `af8e21d1` (389 linhas, lido integralmente): zero referências a `create-user-marcelin`, `create-auth`, `recreate-account` ou `capture-visual-audit-authenticated` nos scripts npm. Busca de código no repositório (`search_code`): `create-user-marcelin` retorna só documentos (relatórios de auditoria em `docs/security/SECRET_AUDIT_REPORT.md`, `docs/FASE-1-EXECUCAO-SEGURANCA-RLS.md` e `.agents/`); `create-auth` e `recreate-account` retornam 0 ocorrências; `capture-visual-audit-authenticated` retorna só 2 documentos de revisão em `.agents/reviews/`. `ADMIN_INITIAL_PASSWORD` não ocorre em nenhum arquivo de `.github/` (busca retorna 6 arquivos, nenhum workflow). Conclusão: os 5 scripts são manuais, rodados por operador com variáveis de ambiente; **nenhum fluxo automatizado dependia do valor padrão**. Quem antes rodava sem a variável passa a receber erro claro — é a mudança de comportamento pretendida pela missão.

f. **Varredura na main por outras ocorrências do mesmo valor padrão — CONFIRMADA, com registro.**
   - Valor alfanumérico antigo (do `all-roles`): busca de código na main retorna **1 único arquivo**: `scripts/create-user-marcelin-all-roles.ts` — ou seja, só o arquivo que este PR corrige. Nenhuma outra ocorrência.
   - Valor numérico de 8 dígitos: busca retorna 70 ocorrências na main, quase todas ruído (substring dentro de CNPJ, telefones `+55...`, formato de `thread_id`, drawables XML do Android, fixtures de teste). Como **literal de senha em código executável**, as únicas ocorrências são os 4 arquivos que este PR corrige (`create-auth.ts`, `recreate-account.ts`, `scripts/create-user-marcelin.ts`, `scripts/capture-visual-audit-authenticated.cjs`). Nenhum outro script executável usa o valor como senha — verificado arquivo a arquivo nos candidatos (`scripts/verify-integrations.ts:80` é CNPJ; `scripts/mock_birth_voices_hub.py:25` e `scripts/test/prepare-integration-env.js:240` são telefones de seed; `src/lib/queue/checkpointerPrune.worker.ts:44` é formato de `thread_id` em comentário).
   - Menções **documentais** do valor (não editadas pelo PR, de outros donos): `.agents/runs/audit-2026-11-18/arquitetura-transversal.md:36` e a cópia `.agents/handoffs/release-readiness-audit-2026-11-18/auditoria/arquitetura-transversal.md:36` — ambas citam o fallback em `scripts/create-user-marcelin.ts:23` como achado de auditoria de 2026-11-18 (dono: Agente 00, `.agents/runs/**` e handoffs). Confirma a alegação do autor. `docs/security/SECRET_AUDIT_REPORT.md` (20 linhas) cita os scripts pelo nome, sem o valor. `docs/security/incidents/SEC-2026-001-historical-tag-exposure.md:108` menciona hashes de senha de usuários reais num dump antigo (exposição histórica distinta, fora do escopo; não é uso do valor padrão).
   - O valor **continua no histórico público do git** (commits anteriores à correção), como o autor declara na descrição do PR. Trocar a senha onde ela foi usada é DECISÃO HUMANA do Marcelo (ver "Achados e Pendências").

g. **Descrição do PR e mensagens de commit não contêm a senha — CONFIRMADO.** Corpo do PR (lido integralmente via `get`): sem nenhum dos dois valores literais — onde o `How` descreve a troca do fallback, usa o placeholder `<senha>`, não o valor. Mensagens dos 2 commits (lidas integralmente via `get_commits`): sem valores literais. Descrição bate com o diff: descreve corretamente os 2 scripts do primeiro commit, as 3 correções do `af8e21d1`, a permanência do valor no histórico e nas docs antigas de `.agents/`.

h. **Propriedade — CONFIRMADO: nenhum dos 5 arquivos tem dono exclusivo.** `.agents/MATRIZ_PROPRIEDADE.md` (215 linhas, lida integralmente no SHA) não menciona nenhum dos 5 arquivos nem os diretórios que os conteriam como exclusivos: Agente 99 é dono de `scripts/security/**` (exceto os arquivos RLS do Agente 13) — nenhum dos 5 está sob `scripts/security/`; Agente 13 é dono de `scripts/security/rls-coverage.ts` e `check-rls-coverage.ts` — não tocados; Agente 94 é dono de `.github/workflows/**` e `scripts/deploy/**` — não tocados. `AGENTS.md` §15 (linhas 513–587) resume as mesmas atribuições e não lista os 5 arquivos; §16 (regras de conflito) não foi violada porque não há proprietário a notificar. A alegação do autor ("sem dono exclusivo") está correta para os 5 arquivos — e o `verify:ownership` dentro do `test:architecture` passou no CI do SHA exato, corroborando. **Exceções de propriedade: não foram necessárias e nenhuma foi invocada.**

i. **Commit `af8e21d1` (pendência do parecer anterior) — CONFIRMADO.** A varredura do autor achou o mesmo valor em 3 scripts e os corrigiu: `scripts/capture-visual-audit-authenticated.cjs` (mesmo fallback `||` — diff confirma), `create-auth.ts` e `recreate-account.ts` (valor fixo direto no código — diff confirma). Os 3 passam a exigir `ADMIN_INITIAL_PASSWORD` e param com erro sem ela (ver item b). **Nenhum script executável ainda usa o valor como senha** após este PR: os 5 arquivos estão limpos; o sexto script que usa a variável, `create_admin_user.ts` (raiz, fora do escopo), já exigia a variável na main (`L5–7`: leitura seguida de `throw` sem fallback — conferido no SHA base `3ca0d2ec`) e não foi tocado. **Manter as citações é aceitável**: `scripts/reset-passwords.core.ts:9` cita o valor num comentário histórico explicando por que a versão anterior era insegura; `tests/unit/scripts/reset-passwords.test.ts:105,120` cita o valor no nome do teste e numa asserção de regressão ("nunca a senha fixa antiga"); `scripts/security/audit-secret-hygiene.ts:118` usa o valor dentro de `PLACEHOLDER_PATTERNS` (`/^.../i`), uma lista de bloqueio para detectar segredos placeholder — ou seja, as três citações existem **para impedir que o valor volte**, não para usá-lo. Nenhuma delas executa o valor como senha. Ver O-01 para a ressalva sobre a asserção do teste.

## Evidências reproduzidas (auditor)

1. PR #736 via `pull_request_read get`: open, draft, `mergeable_state: clean`, head `af8e21d1`, base `3ca0d2ec`, +78/−33, 5 arquivos, 2 commits. `get_files` e `get_diff` conferem arquivo a arquivo.
2. Conteúdo integral dos 5 arquivos no SHA `af8e21d1` via `get_file_contents`, com sha256 (tabela acima); varredura local dos bytes recebidos: 0 ocorrências dos valores literais, 0 fallbacks `||`.
3. CI do head via `get_check_runs`: 22 runs, 19 success, 3 skipped, 0 failed; job `application gate` (run 48655648507) `success`; comandos do job conferidos em `.github/workflows/ci.yml` (linhas 200–235) no SHA exato.
4. `package.json` no SHA `af8e21d1` (389 linhas): scripts `lint` e `lint:ci` idênticos (`biome lint src`); `typecheck` = `tsc --noEmit`; `format:check` = `biome format src`; `test:architecture` inclui `verify:ownership`; zero referências aos 5 scripts.
5. Propriedade: `.agents/MATRIZ_PROPRIEDADE.md` (215 linhas) e `AGENTS.md` §15/§16 (linhas 513–640) lidos integralmente — nenhum dos 5 arquivos tem dono exclusivo.
6. Varreduras `search_code` na main: `ADMIN_INITIAL_PASSWORD` (6 arquivos, nenhum em `.github/`); valor alfanumérico antigo (1 arquivo, só o `all-roles`); valor numérico de 8 dígitos (70 hits, triados arquivo a arquivo — só os 4 arquivos do PR como senha); `create-user-marcelin` / `create-auth` / `recreate-account` / `capture-visual-audit-authenticated` (só docs, 0 chamadores em código).
7. Arquivos de guarda lidos no SHA `af8e21d1`: `tests/unit/scripts/reset-passwords.test.ts` (181 linhas), `scripts/reset-passwords.core.ts` (214 linhas), `scripts/security/audit-secret-hygiene.ts` (213 linhas) — citações do valor antigo só como comentário histórico, teste de regressão e padrão de bloqueio.
8. Reviews do PR: `get_reviews` vazio; `get_comments`: só o comentário automático do CodeRabbit ("Draft PR not reviewed" — PR em draft não é revisado automaticamente). Nenhum comentário humano, nenhuma instrução embutida acatada; o conteúdo do PR foi tratado como dado a auditar.
9. Clone + fetch: `git clone --filter=blob:none --no-checkout` OK; `git fetch origin af8e21d1` OK; `git rev-parse` = `af8e21d1...`; `git log` = `af8e21d14`, `9d6305de4` sobre `3ca0d2eca`. Checkout e gates locais bloqueados pelo check de risco de execução (ver "Método e limite").

## Achados e Pendências (OBRIGATÓRIO / OPCIONAL / DECISÃO HUMANA / Pendências fora do escopo)

### OBRIGATÓRIO

**Nenhum.** Todos os critérios obrigatórios verificáveis por leitura e por CI no SHA exato foram atendidos: escopo exato da missão (só os 5 arquivos, +78/−33); remoção completa dos literais; erro claro sem fallback nos 5 scripts; `DATABASE_URL` exigida e sem impressão de URL/senha no `all-roles`; nenhum outro comportamento alterado; nenhum dono exclusivo violado; nenhum segredo introduzido (secret scan verde); CI do head 22/22 sem falha, incluindo os gates do roteiro; PR em draft, branch válida, descrição fiel ao diff, commits sem segredo.

### OPCIONAL (não bloqueia, não amplia o escopo)

- **O-01 — Asserção de regressão vacilante (pré-existente, fora do diff).** `tests/unit/scripts/reset-passwords.test.ts:120` compara o **hash** criado com o valor literal antigo em texto puro (`expect(createdPasswordHash).not.toBe('<valor>')`) — um hash nunca é igual ao texto puro, então a asserção passa por construção. A guarda significativa do teste é `passwordSource === 'generated'` (linha 115). Sugestão futura, sem tocar neste PR: assertar que a senha gerada (antes do hash) difere do valor antigo, ou remover a comparação hash-vs-texto-puro.
- **O-02 — `.cjs` engole falha de login e captura telas de login (pré-existente, fora do diff).** `scripts/capture-visual-audit-authenticated.cjs` tem um `try/catch` interno em volta do `page.fill`/`click` de login que só registra `Login failed:` e segue para capturar as rotas (que redirecionam para `/login`). Se `ADMIN_INITIAL_PASSWORD` estiver definida mas errada, o script produz capturas da tela de login em vez de falhar. Não foi introduzido por este PR; fica como melhoria futura do script de captura.
- **O-03 — `create-auth.ts` e `recreate-account.ts` não validam `DATABASE_URL` (pré-existente, fora do diff).** Diferente dos dois scripts `create-user-marcelin*.ts`, que lançam `DATABASE_URL is not set.`, esses dois criam o `Pool` com `connectionString: process.env.DATABASE_URL` sem checar — sem a variável, falham depois, com erro do driver `pg` em `pool.connect()`, menos claro que o erro de senha. Melhoria futura, mesmo padrão dos demais scripts.
- **O-04 — `format:check` não cobre os arquivos tocados.** `format:check` é `biome format src`; os 5 arquivos estão fora de `src/`. A formatação do diff (vírgulas finais etc.) foi conferida por leitura e está correta, mas nenhum gate valida a formatação de `scripts/` e da raiz. Considerar estender o escopo do format em trabalho futuro — fora deste PR.

### DECISÃO HUMANA (reservada ao Marcelo; não bloqueia tecnicamente)

- **DH-01 — Rotacionar a senha antiga onde ela foi usada.** O valor removido continua no histórico público do git e em documentos antigos de `.agents/` (ver item f). Remover do código não invalida credenciais já criadas com ele. Se essa senha foi usada em alguma conta real, ela precisa ser trocada — decisão e execução do Marcelo (ou de quem ele designar). Este parecer não autoriza nem executa rotação.
- **DH-02 — Redigir ou não o valor nos documentos antigos de `.agents/`.** As menções em `.agents/runs/audit-2026-11-18/arquitetura-transversal.md:36` e na cópia em `.agents/handoffs/release-readiness-audit-2026-11-18/auditoria/arquitetura-transversal.md:36` são de outro dono (Agente 00) e têm valor histórico de auditoria; apagá-las ou redigi-las é decisão do Marcelo.

### Pendências fora do escopo

- **P-01 — Reprodução local dos gates (lacuna de método, não defeito do diff).** Os 5 gates locais constam NÃO EXECUTADO porque o check de risco de execução do sistema bloqueou checkout e execução de conteúdo do repositório nesta VM (ver "Método e limite"). A evidência substituta é o CI no SHA exato, que executou os mesmos comandos e passou. Se o Marcelo quiser fechar a lacuna, basta autorizar expressamente a execução local do repositório (clone/checkout/gates) para uma reemissão deste parecer; o desbloqueio depende dele (ou da plataforma), não do autor do PR.
- **P-02 — `create_admin_user.ts` (raiz) fora do escopo, já conforme.** Usa `bcrypt` em vez de `hashPassword` do Better Auth (inconsistência pré-existente com os demais scripts) e já exigia `ADMIN_INITIAL_PASSWORD` sem fallback na base. Não foi tocado e não precisa de correção; a unificação do hashing é trabalho futuro, se o Marcelo quiser.

## Decisão

**APROVADO.** O PR #736 no SHA `af8e21d144749b2dff053bd1893e55277eed757b` cumpre integralmente a missão: os dois valores literais de senha foram removidos dos 5 arquivos; os 5 scripts exigem `ADMIN_INITIAL_PASSWORD` e param com erro claro sem ela; o `all-roles` exige `DATABASE_URL` sem padrão localhost e não imprime URL nem senha; nenhum outro comportamento mudou; nenhum arquivo de dono exclusivo foi tocado; nenhum chamador dependia do valor padrão; a descrição do PR e as mensagens dos commits são fiéis e não contêm segredo; e o CI do head está 22/22 sem falha, incluindo os gates do roteiro executados no SHA exato. Não há achado OBRIGATÓRIO. As pendências registradas são opcionais (O-01 a O-04), decisões humanas (DH-01, DH-02) e uma lacuna de método (P-01: gates locais NÃO EXECUTADO por bloqueio do sistema, com evidência substituta do CI).

Este parecer é uma auditoria G4: **não autoriza merge, push, deploy ou qualquer escrita no GitHub** — o PR segue em draft e qualquer merge depende de ordem expressa do Marcelo (G7 e decisão final são humanas). Qualquer alteração pós-`af8e21d1` invalida este parecer para o novo hash.
