# Parecer G4 — PR #735 — saneamento de `AuditLog.details` nos 7 escritores diretos

- **Auditor (Agente 09):** Silas (executado por Muse)
- **Runtime da Auditoria:** Muse
- **Agente Avaliado (ID):** Agente 08 (Dora) — PR #735
- **Runtime do Avaliado:** Claude (Claude Duet)
- **Onda/Branch:** `agente/08-auditlog-sanitize-continuacao` → `main`
- **Hash/Commit Auditado:** `5dea92da4cb0c4964a49159de5c7c853ff72e726` (base `main@3ca0d2eca30c2b52ce32493c0274e34afe7b414a`; escopo: `git diff 3ca0d2ec...5dea92da`, 14 arquivos, +301/−32)
Parecer: BLOQUEADO

## Arquivos auditados

SHA-256 (16 primeiros hex) do conteúdo obtido via API do GitHub (`get_file_contents`, SHA `5dea92da`, salvo em `/tmp` e conferido com `sha256sum`; exceto onde indicado):

| Arquivo | sha256 (16 hex) | Origem |
|---|---|---|
| `src/features/automations/automation-history.service.ts` | `07c855f650de2c43` | API, head |
| `src/features/commercial-intelligence/infra/PrismaRebalanceApprovalStore.ts` | `76a14f194127ccbd` | API, head |
| `src/features/intelligence/services/aiPendingAction.service.ts` | `21ce409a7cd4d12d` | API, head |
| `src/features/lgpd/dsrRequest.service.ts` | `4644e4541e8e8fdd` | API, head |
| `src/lib/voice-hub/repositories/auditLogRepository.ts` | `545b9d793f1aa6e1` | API, head |
| `src/shared/services/dataSubjectErasure.service.ts` | `7adabbe4ed4dce12` | API, head |
| `src/shared/services/dataSubjectPortability.service.ts` | `d0b29570612fa854` | API, head |
| `tests/unit/commercial-intelligence/PrismaRebalanceApprovalStore.test.ts` | `9a7220e068ceffb3` | API, head |
| `tests/unit/features/automations/automation-history.service.test.ts` | `0fc5e7f8a770b137` | Reconstruído do patch do diff da API (arquivo novo, conteúdo integral no patch) |
| `tests/unit/lib/voice-hub/auditLogRepository.test.ts` | `98dcb93344e93953` | Reconstruído do patch do diff da API; idêntico ao mesmo arquivo no commit de origem `682053575a` |
| `src/lib/security/auditSanitizer.ts` | `3a129abc2c24534a` | API, **base** `3ca0d2ec` (o PR não toca este arquivo; head == base neste arquivo) |
| `src/lib/queue/deadLetter.ts` | `82a87661de813683` | API, head (fora do escopo; lido para o item j) |
| `.agents/MATRIZ_PROPRIEDADE.md` | `67f852672dd5a798` | API, head == base |
| `tests/unit/features/intelligence/services/aiPendingAction.feedback.test.ts` | — não obtido | `get_file_contents` bloqueado por HTTP 429 (ver B-03) |
| `tests/unit/features/lgpd/dsrRequest.service.test.ts` | — não obtido | idem |
| `tests/unit/services/portability-full-export.test.ts` | — não obtido | idem |
| `tests/unit/shared/services/dataSubjectErasureCascade.test.ts` | — não obtido | idem |

Metadados do PR confirmados via `pull_request_read` (método `get`): `open`, `draft: true`, `merged: false`, `mergeable_state: "unstable"`, head `agente/08-auditlog-sanitize-continuacao @ 5dea92da4cb0c4964a49159de5c7c853ff72e726`, base `main @ 3ca0d2eca30c2b52ce32493c0274e34afe7b414a`, 1 commit, 14 arquivos, +301/−32, 2 comentários (não lidos — ver B-03). `get_files` confirma os 14 arquivos e as contagens por arquivo, somando +301/−32.

## Verificações de Gate

- [x] **P1 — Escopo do diff:** 14 arquivos, exatamente os 7 de `src/` + 7 de `tests/` da missão; nada fora do escopo (`get_files` + diff integral lido).
- [x] **P2 — Mudança mínima e simples:** cada arquivo de `src/` muda só import + embrulho do `details` em `sanitizeAuditPayload` (ou só o `note`, no Store); sem refatoração alheia.
- [x] **P3 — Código morto / imports órfãos / debug / TODO:** nenhum import adicionado fica sem uso; nenhum `console.log`, log de debug ou TODO no diff.
- [ ] **P4 — Gates de execução (prisma generate, tsc, lint, format:check, test:architecture, testes do escopo): NÃO EXECUTADO** — reprodução local bloqueada por check de risco de execução do sistema; aguarda autorização expressa do Marcelo (ver B-02).
- [ ] **Propriedade (§15/§16): NÃO VERIFICADO** — 3 arquivos são de donos alheios na MATRIZ e a exceção alegada no corpo do PR não pôde ser conferida (AGENTS.md §15/§16 e mensagem do commit não lidos — ver B-01 e B-03). `test:architecture` NÃO EXECUTADO (B-02).
- [x] **Segurança/LGPD/Tenancy (por leitura):** `tenantId` preservado em todas as 7 escritas; nenhum vazamento entre organizações introduzido; nenhum segredo, URL de banco ou dado pessoal real no diff; erros de auditoria não expõem PII (ver itens a–j).
- [ ] **Evidências (reprodução independente):** nenhuma evidência de execução reproduzida — todos os gates de execução e a CI estão NÃO EXECUTADOS (B-02, item i).

## Itens específicos do PR

**a. Cada um dos 7 escritores passa `details` por `sanitizeAuditPayload` — OK (por leitura).**
Cada arquivo de `src/` tem exatamente **um** `prisma.auditLog.create` (nenhum `createMany`/`upsert`), e todos os 7 estão embrulhados; não há segundo caminho de escrita direta em nenhum dos arquivos (varredura `auditLog` case-insensitive no head):
- `automation-history.service.ts:85` (create) / `:93` (`details: JSON.stringify(sanitizeAuditPayload(details))`); caminho único `record()`; erro é pré-sanitizado por `sanitizeAutomationError` e depois passa pelo choke point global.
- `PrismaRebalanceApprovalStore.ts:46` (create) / `:54` (`details: JSON.stringify(sanitizedRecord)`), com `note` saneado em `:38–45`.
- `aiPendingAction.service.ts:338` (create) / `:346–354` (`sanitizeAuditPayload({...})`); único caminho, dentro de `try` cuja `catch` só loga ids (`:372–375`).
- `dsrRequest.service.ts:103` (create) / `:109–111`; escrita centralizada em `auditDsr()` (`:95`), usada pelos 3 call sites (`:231`, `:290`, `:342`); `catch` best-effort só loga o erro (`:117`).
- `auditLogRepository.ts:41` (create) / `:48–49` (`details === undefined ? null : JSON.stringify(sanitizeAuditPayload(data.details))`); `null` preservado quando omitido.
- `dataSubjectErasure.service.ts:293` (create via `tx.auditLog`, dentro da transação) / `:300–311`.
- `dataSubjectPortability.service.ts:320` (create) / `:327–338`; `catch` só faz `logger.warn` (`:341–343`).

**b. `PrismaRebalanceApprovalStore`: só o `note` é saneado; idempotência preservada — OK (por leitura).**
`save()` (`:38–45`) sanitiza só `record.note` quando definido; `leadId`/`fromOwner`/`toOwner`/`decision` seguem byte-idênticos em `details`. `findByRecommendation()` (`:20–35`) desserializa `details` e devolve o registro; a comparação `samePayload` vive no chamador, fora deste arquivo, sobre os campos preservados. O teste novo (`PrismaRebalanceApprovalStore.test.ts`) afirma a preservação desses 4 campos e o mascaramento de e-mail/CPF em `note` — alegação não executada (item h). Ressalva: `fromOwner`/`toOwner` são e-mails em claro em `details` por desenho — ver DH-01.

**c. `dataSubjectErasure` e `dataSubjectPortability`: hashes e contadores — OK PARCIAL (por leitura, com ressalva O-01).**
Os contadores são números e passam intactos por `sanitizeValue` (`auditSanitizer.ts`: `typeof value === 'number'` retorna o valor). Os hashes (`subjectHash`, `dataSubjectHash`, `:300–311` erasure / `:327–338` portability) são strings hex de 64 caracteres e passam por `maskPiiInText` — as chaves não casam `AUDIT_SENSITIVE_KEY` (não contêm `token|secret|password|...`). Se `maskPiiInText` preserva hex de 64 caracteres **não pôde ser verificado por leitura**: `src/lib/security/piiMask.ts` não foi lido (HTTP 429, B-03). Os testes adicionados afirmam `subjectHash` `/^[0-9a-f]{64}$/` e `dataSubjectHash` preservado — alegação não executada (item h). Não há falha evidenciada; há verificação pendente (O-01).

**d. `dataSubjectPortability.service.ts`: conflito de import — OK.**
`sanitizeAuditPayload` importado (`:5`) e usado (`:328`); `AppError` importado (`:6`) e usado (`:140`, `throw new AppError(...)`). Ambos os imports têm uso real; nenhum órfão.

**e. Fidelidade à origem (`682053575a`, PR #584) — OK (por leitura, parcial — ver B-03).**
Conteúdo de `682053575a` lido via API (`get_file_contents` com `sha=682053575a`) e comparado com o head:
- `src/`: os 6 arquivos obtidos na origem são **byte-idênticos** ao head quanto ao trecho saneado (mesmo import, mesmo call site). `dataSubjectErasure.service.ts` difere da origem só onde a `main` evoluiu depois: a origem ainda tinha o expurgo físico de logs (`tx.auditLog.deleteMany`, origem `:278–287`); o head preserva a conservação append-only da `main` (LGPD Art. 16, I, head `:278–285`, `priorAuditLogsPurged = 0`). O `deleteMany` **não** foi carregado — correto, pois conflitaria com a imutabilidade append-only. O arquivo `dataSubjectPortability.service.ts` na origem **não** foi lido (429).
- `tests/`: os 4 arquivos de teste obtidos na origem já contêm **exatamente** as asserções que o PR adiciona (`dsrRequest.service.test.ts:106–111`; `portability-full-export.test.ts:164–167`; `dataSubjectErasureCascade.test.ts:103–107`); `auditLogRepository.test.ts` da origem é byte-idêntico ao arquivo "novo" do PR (sha256 `98dcb93344e93953` nos dois). Não há conteúdo a mais nem a menos no que foi comparado. Não verificado: origem de `dataSubjectPortability.service.ts`, `PrismaRebalanceApprovalStore.test.ts` e `automation-history.service.test.ts` (429).

**f. Testes usam só dados sintéticos — OK.**
Varredura do diff integral: e-mails só `example.com` (exceto `alice@silva.com.br`, que é o fixture **pré-existente** do teste de portabilidade — origem `:46` — apenas referenciado pela asserção nova, não introduzido pelo PR); CPF só `123.456.789-09` (CPF de teste); telefone só `(11) 98765-4321`. `tok_real_123456`, `cred-secreta` e `segredo-nao-persistir` são valores fictícios explícitos de teste. Nenhum dado real.

**g. Exceção de propriedade (§15/§16) — NÃO VERIFICADO.**
- O que a MATRIZ lida (`.agents/MATRIZ_PROPRIEDADE.md`, head, sha256 `67f852672dd5a798`) estabelece: `08` é dono de `src/features/privacy/**` e `src/shared/services/dataSubject*.ts` (`:16`) — cobre `dataSubjectErasure.service.ts` e `dataSubjectPortability.service.ts`. **Não** cobre: `src/features/commercial-intelligence/**` → `49` (`:73`); `src/lib/voice-hub/**` → `60` (`:92`); `src/features/automations/**` → `76` (`:112`). `src/features/lgpd/**` (`dsrRequest.service.ts`) e `src/features/intelligence/**` (`aiPendingAction.service.ts`) **não têm mapeamento explícito** na MATRIZ lida. Testes: `tests/unit/**` → `03` com co-propriedade governada (cada especialista pode editar o teste dedicado ao seu módulo sob revisão do Agente 09) — os 7 testes estão cobertos por essa regra, sujeitos a este parecer.
- A alegação do corpo do PR ("Exceção de propriedade (§15/§16) registrada no commit: autorizada pelo 00 por ordem do Marcelo, DEM pós-567") **não pôde ser conferida**: `AGENTS.md` §15/§16 não foi lido (HTTP 429, B-03) e a mensagem do commit `5dea92da` não foi lida (`get_commit` é classificado como escrita pelo conector e recusado por `call-read-tool`; `list_commits` não foi tentado após o 429). Ver B-01: merge bloqueado até essa confirmação.

**h. Testes — NÃO EXECUTADO.**
Execução local bloqueada (B-02). Alegação do autor, registrada como **não reproduzida**: 7 arquivos, 18 testes passando, incluindo o de idempotência do `PrismaRebalanceApprovalStore`. Contagem por leitura (parcial): os 3 testes novos têm 1 + 1 + 2 `it()`; os testes de origem lidos têm 6 (`dsrRequest`) + 3 (portabilidade) + 1 (erasure) `it()`; o `aiPendingAction.feedback.test.ts` (base e origem) não foi lido (429) — o total de 18 não pôde ser conferido por leitura.

**i. CI — NÃO EXECUTADO.**
`pull_request_read` método `get_status` no PR #735 retornou `{"state":"pending","sha":"5dea92da...","total_count":0,"statuses":[]}` — nenhum status combinado exposto. O conector GitHub **não expõe ferramenta de check-runs** (`list-tools` conferido: não há `check-runs`/`get_check_runs`). A alegação do autor (vermelho de `validate-agent-rules` vindo da branch antiga `claude/08-auditlog-sanitize` no mesmo SHA; run na branch `agente/08-auditlog-sanitize-continuacao` passou) **não pôde ser verificada**: não há como obter check-runs nem o `head_branch` de cada run por este conector, e novas chamadas foram interrompidas pelo 429 (B-03). Registrado ainda: `mergeable_state: "unstable"` no PR.

**j. Pendência conhecida fora do escopo (`deadLetter.ts`, LGPD B-13) — CONFIRMADA, com correção de enquadramento (ver P-01).**
`src/lib/queue/deadLetter.ts` (head) grava `AuditLog` em `:86–103` sem chamar `sanitizeAuditPayload` — a afirmação literal do PR está correta. Porém a leitura mostra que o arquivo **não** grava PII em claro: `data` passa pelo sanitizador local `sanitize()` (`:9–28`, `maskPiiInText` + `SENSITIVE_KEY`) e `lastError` por `sanitizeError()` (`:31–43`, `maskPiiInText`). A pendência real é a **unificação no choke point global**, não um vazamento ativo. Fora do escopo deste diff; não é falha deste PR.

## Evidências reproduzidas (auditor)

Lido via API do GitHub (conector `/opt/hatch/bin/github`, `call-read-tool`), sem nenhuma execução local de código do repositório:
- `pull_request_read` `#735`: `get` (metadados, corpo, head/base, +301/−32, 14 arquivos, draft, `mergeable_state: "unstable"`), `get_diff` (diff integral, 23.036 caracteres, lido por completo), `get_files` (14 arquivos com adições/remoções por arquivo), `get_status` (`pending`, `total_count: 0`, `statuses: []`).
- `get_file_contents` em `5dea92da` (head), `3ca0d2ec` (base) e `682053575a` (origem): 7 arquivos `src/` em head+base; sanitizer na base; `deadLetter.ts` no head; MATRIZ no head/base; 4 testes na origem; 1 teste novo no head. Diff local base→head dos 7 `src/` reproduz exatamente o diff do PR. Diff origem→head: idêntico em 5 `src/`; `dataSubjectErasure` difere só pela evolução append-only da `main`.
- `list-tools`: confirmado que o conector não oferece leitura de check-runs; `get_commit` é classificado como escrita e recusado por `call-read-tool`.

**NÃO EXECUTADO (o quê e por quê):**
- Todos os gates de execução (prisma generate, `tsc --noEmit`, lint, `format:check`, `test:architecture`, testes unitários do escopo, integração, e2e, build): **proibidos nesta rodada** — reprodução local bloqueada por check de risco de execução do sistema; aguarda autorização expressa do Marcelo (B-02). As alegações de gate do corpo do PR (`tsc` exit 0, lint exit 0 com 1555 warnings, `format:check` sem correções, `test:architecture` exit 0, 18 testes passando; integração/e2e/build não executados pelo autor) ficam registradas como **alegações não reproduzidas**.
- CI do SHA exato: sem ferramenta de check-runs no conector; `get_status` vazio (item i).
- Leituras incompletas por HTTP 429 no conector GitHub (B-03): `AGENTS.md` §15/§16, mensagem do commit `5dea92da`, `piiMask.ts`, 4 testes modificados em head/base, `dataSubjectPortability.service.ts` e 2 testes novos na origem, 2 comentários do PR.

## Achados e Pendências

### OBRIGATÓRIO

- **B-01 — Exceção de propriedade (§15/§16) não verificada; merge bloqueado até confirmação.** O diff toca arquivos de donos alheios na MATRIZ (`PrismaRebalanceApprovalStore.ts` → 49; `auditLogRepository.ts` → 60; `automation-history.service.ts` → 76) e dois arquivos sem mapeamento explícito (`dsrRequest.service.ts`, `aiPendingAction.service.ts`). A exceção alegada no corpo do PR não foi conferida (AGENTS.md §15/§16 e mensagem do commit não lidos — B-03). Não é uma falha provada do diff; é uma verificação de governança pendente que **bloqueia o merge** até ser confirmada pelo coordenador/Marcelo. Quem desbloqueia: Marcelo (ou o 00 com a evidência da autorização) apresentando a exceção registrada cobrindo os 14 arquivos.

### BLOQUEIO REAL

- **B-02 — Reprodução local dos gates bloqueada por check de risco de execução do sistema.** Causa: check do sistema proibiu `git clone/checkout/diff`, `npm/npx install`, `tsc`, `vitest`, `lint`, `build` e qualquer execução de código do repositório nesta rodada. Evidência: ordem expressa na tarefa de auditoria. Quem desbloqueia: autorização expressa do Marcelo. Enquanto isso, nenhum gate pode ser dado como aprovado.
- **B-03 — Leituras via API do GitHub interrompidas por HTTP 429 (rate limit do MCP).** Causa: após ~30 leituras, o conector passou a responder `MCP request failed with HTTP 429: too many requests`. Por política, 429 é hard stop: nenhuma nova chamada ao provedor foi feita (sem retry, sem outro endpoint, sem delegação). Evidência: erros registrados nas saídas de `get_file_contents` a partir da metade da varredura. Impacto: itens (c) parcial, (e) parcial, (g), (h) parcial e (i) ficaram sem a leitura completa — listados em "NÃO EXECUTADO". Quem desbloqueia: o tempo (janela de rate limit) e/ou nova rodada de leitura pelo coordenador.

### OPCIONAL

- **O-01 — Confirmar que `maskPiiInText` preserva hash SHA-256 hex (64) e datas ISO.** `sanitizeAuditPayload` passa strings por `maskPiiInText` (`auditSanitizer.ts`); `piiMask.ts` não foi lido (B-03). Se algum padrão de `piiMask` casar com trechos de hex de 64 caracteres ou de timestamp ISO, `subjectHash`/`dataSubjectHash`/`exportedAt` seriam alterados — o que quebraria a comprovação do exercício do direito (LGPD Art. 18) e as asserções dos testes novos. Verificar por leitura de `piiMask.ts` e pela execução dos testes quando os gates forem desbloqueados (B-02).
- **O-02 — `format:check` não reproduzido.** A formatação do diff (ex.: quebra de linha do import em `dsrRequest.service.ts:9`, indentação do ternário em `auditLogRepository.ts:48–49`) não foi validada por execução. Não há indício de problema por leitura; só falta o gate.

### DECISÃO HUMANA

- **DH-01 — E-mails de `fromOwner`/`toOwner` permanecem em claro em `AuditLog.details` no `PrismaRebalanceApprovalStore`.** Por desenho da missão (só o `note` é saneado, para preservar o replay idempotente), os e-mails dos donos anterior/novo seguem gravados em texto claro e o teste novo **trava** esse comportamento (`parsed.fromOwner`/`toOwner` em claro). É um trade-off LGPD × idempotência: aceitar o claro, ou mudar o contrato (ex.: comparar hashes dos e-mails no `samePayload`). Decisão reservada ao Marcelo; não bloqueia tecnicamente este diff, que cumpre a missão como especificada.

### Pendências fora do escopo

- **P-01 — LGPD B-13 (`src/lib/queue/deadLetter.ts`): unificação no choke point global, sem vazamento ativo evidenciado.** O arquivo grava `AuditLog` sem `sanitizeAuditPayload` (`deadLetter.ts:86–103`), mas já mascara PII com sanitizador local (`sanitize()` `:9–28` e `sanitizeError()` `:31–43`, ambos com `maskPiiInText`). Correção de enquadramento: a pendência é trocar o sanitizador local pelo `sanitizeAuditPayload` global (e cobrir `queue`/`jobName`/`correlationId`, hoje fora da máscara), não estancar um vazamento. Não é falha deste PR.

## Decisão

**BLOQUEADO** (commit `5dea92da4cb0c4964a49159de5c7c853ff72e726`).

A revisão por leitura não encontrou falha em critério OBRIGATÓRIO no diff: os 7 escritores sanitizam `details` em todos os caminhos, o conteúdo é fiel à origem `682053575a` (com a evolução append-only da `main` corretamente preservada) e os testes usam só dados sintéticos. Mas nenhum gate foi reproduzido — execução local bloqueada (B-02) — e a exceção de propriedade não foi verificada (B-01, agravada pelo 429 em B-03). Qualquer alteração depois deste SHA invalida o parecer. Este parecer não autoriza merge: é decisão do Marcelo (ordem expressa).
