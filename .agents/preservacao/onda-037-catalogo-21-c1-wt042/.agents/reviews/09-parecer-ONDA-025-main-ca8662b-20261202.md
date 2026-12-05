# PARECER 09-SILAS — ONDA-025 · merge com a `main` · `integracao/onda-025-main` @ `ca8662b68a`

Auditor (Agente 09): Silas — sessão Claude Code (desktop).

Agente avaliado: **00 — Astra**, autor do merge, da formatação e da correção, por ordem humana "merge com a main antes de homologar". Os commits trazem `Co-Authored-By: Claude`, o mesmo runtime do auditor (ver A6).

Hash auditado: `ca8662b68a96a68d09e77b94f45dec65fc58b7ac`. Qualquer alteração depois deste hash invalida o review.

Cadeia:
- `f7580f78e7` (APROVADO COM RESSALVAS; ver `09-parecer-ONDA-025-limpo-f7580f7-20261202.md`)
- → `0f5548350a`
- → `210ae52358` (merge de `origin/main` `9dbb4445c9`)
- → `cfddc0c970` (formatação)
- → `ca8662b68a` (testes restaurados)

Data: 2026-12-02 · Missão: `AGENTE-09-20261202-ONDA025-MAIN`.

A evidência declarada pelo autor **não foi usada** como prova. Abaixo está só a medição do auditor.

## 1. Commits
| Commit | Verificação | Resultado |
|---|---|---|
| `0f5548350a` | `patch-id` comparado com `b0b5a432c0` (ponta da candidata) | **igual** (`c34f00149130`); só `hubTasks.service.test.ts`. Fecha o R-BASE do parecer anterior ✔ |
| `210ae52358` | pais `0f5548350a` e `9dbb4445c9` (= `origin/main`); merge-base `95db5dbd59` | ✔ |
| `cfddc0c970` | 27 arquivos: os 26 `.ts`/`.tsx` têm **AST idêntico** antes e depois (TS compiler API, parênteses transparentes; o controle negativo `1`→`2` acusa DIFF). Em `design-v2.css` só muda espaço em branco. Os 27 vieram da `main` sem alteração (o blob no merge é igual ao da `main`) | **só formatação** ✔. Pré-existente: esses 27 arquivos da `main` não estão formatados segundo o biome 2.6.8 do lockfile |
| `ca8662b68a` | só `whatsapp.service.send.test.ts` (+78), blob `599a32c1be` = versão da candidata `0f5548350a`. A versão da `main` (`826938ec4e`) é **subconjunto estrito** dela (0 linhas removidas) | corrige a perda de testes descrita em §2 ✔ |

## 2. Integridade do merge (perda de mudanças)
Método: refiz o merge automático com `git merge-tree --write-tree` (objetos num diretório temporário, sem escrita no repositório) e comparei a árvore resultante com `210ae52358`.
- **57 arquivos diferem: os 56 em conflito e mais 1.** O único fora da lista de conflitos é `src/lib/queue/whatsappCommand.queue.ts`, declarado pelo autor: recebe `enforceBusinessWindow` no `SendWhatsAppMessageContext`, que foi movido para a fila pelo fix de ciclo da `main`. **Nenhuma mudança não conflitante foi perdida.**
- Arquivos de código em conflito:

| Arquivo | Resolução | Avaliação |
|---|---|---|
| `ci.yml`, `dependency-review.yml`, `.trivyignore.yaml`, `trivy-pr-gate.test.ts`, `AUDIT_WAIVERS.md` | lado candidata | contra a `main`, a diferença é **só comentário/registro** da ONDA-045, mais o `if: ${{ !cancelled() }}` da ONDA-018 (vindo da candidata). Listas de waiver vazias nos dois lados; `fail-on-severity` mantido ✔ |
| `nginx/birthhub360.conf` | lado `main` | a candidata não perde nada (o "−" é só `localhost`→`127.0.0.1` da `main`); ganha os blocos P0-07 (`/sw.js`, sem cache de proxy e com headers de segurança) ✔ |
| `cnpj.service.ts` | lado `main` | `sanitizeCnpj` faz o mesmo `replace(/\D/g,'')`, e `isValidCnpj` continua antes do provider: **equivalente** (P0-02 preservado) ✔ |
| `hubTasks.service.ts` | lado candidata | a mesma autorização da `main` `7f70697a70`: ADMIN/GESTOR passam direto; os demais só alteram tarefa em que são `CREATED_BY` ou `RESPONSIBLE_ID`; 404 sem tarefa; a listagem continua com criadas + atribuídas e dedup ✔ |
| `command.processor.ts` | comentário | ✔ |
| `offlineSync.service.test.ts` | lado `main` | troca a string literal por `IDEMPOTENCY_HEADER_NAME` ✔ |
| `baileys.client.ts` | lado `main` | a candidata tinha a cadeia por organização (ONDA-022/P1-01); a `main` tem uma serialização equivalente (`organizationChains`), com testes de concorrência em `baileys.client.test.ts` ✔ |
| `whatsapp.service.ts` / `whatsappCommand.queue.ts` | manual | ordem no envio: `isOptedOut` → `enforceBusinessWindow` (ONDA-022, preservado) → `throttle` → presença `composing` → `sendMessage`, todos com `withTimeout` ✔ |
| `whatsappMessage.service.ts` e teste | lado `main` | o opt-out STOP da `main` (`recordOptOutAndPurgePendingJobs`, só `inbound`) é superconjunto do da candidata; os testes POS4 cobrem STOP sem lead, número desconhecido, com lead e mensagem comum ✔ |
| `whatsapp.service.send.test.ts` | lado `main` em `210ae52358` | **defeito encontrado: os 3 testes de `enforceBusinessWindow` (ONDA-022/P1-01b) foram perdidos.** **Corrigido em `ca8662b68a`** (ver §1) ✔ |

## 3. Pontos pedidos
| Ponto | Evidência em `ca8662b68a` | Resultado |
|---|---|---|
| T2: cookies | `src/lib/auth/cookie-security.ts` presente, com diferença da `main` só de formatação (`cfddc0c970`); `src/lib/auth.ts` com o mesmo blob da `main` (`485c4492f6`) | ✔ |
| T2: tenant | `cadenceRun.worker.ts` e `cadenceWebhookResolver.ts` com o mesmo blob da `main`; lookup com `organizationId: { in: runOrgIds }` | ✔ |
| M-P0-07 | `frontend.ts` com o mesmo blob da `main` (`d8b56f9629`); nginx P0-07 presente | ✔ |
| B1 | `PrismaCalendarSchedulerPort.ts` = `9ec5af678d` (`null`); teste de integração `toBeNull()` | ✔ (integração não executada) |
| Booking | `booking.routes.ts:548`: `googleEventId ?? null`; nenhum `fallback-event-${…}` ou `` `booking-${…}` `` em `src` | ✔ |
| WhatsApp | janela comercial, opt-out STOP e throttle presentes e testados (§2) | ✔ |

## 4. Verificação independente do auditor
Ambiente: worktree do auditor `D:\Github\Birthub-360-worktrees\audit-09-0856385`, em detached HEAD, com lockfile `1f0772a4c1`, o mesmo da `main` e do objeto. O `node_modules` veio do `npm ci` do auditor com esse lockfile, e `npm ls --depth=0` não acusa pacote faltante nem inválido. Rodei `prisma generate` com o schema do objeto. Status limpo antes e depois; `worktree-health.sh` → **APROVADO** em `cfddc0c970` e em `ca8662b68a`. Execução com `MEILI_MASTER_KEY=ci-test-meili-key`, como na CI (`ci.yml:154`).

| Verificação | SHA | Resultado |
|---|---|---|
| `biome lint src` (2.6.8) | `cfddc0c970` | exit 0 (só warnings e infos) |
| `format:check` equivalente à CI (`git archive` com LF, `biome format src --line-ending=lf`) | `cfddc0c970` e `ca8662b68a` | **exit 0**, 2657 arquivos |
| `npm run typecheck` (`tsc --noEmit`) | `cfddc0c970` | **exit 0**, 0 linhas |
| `npm run typecheck` | `ca8662b68a` | **exit 0**, 0 linhas |
| **`test:unit` completo** (`vitest.unit.config.ts`, `--no-file-parallelism`) | `cfddc0c970` | exit 0: **1049 arquivos, 8737 passed, 1 skipped, 0 failed** (8738). O skip é o `Drawer.test.tsx` (foco ao fechar), um `skip` declarado no código e não falha de ambiente. `backup-encrypted.sh` e `cookie-security` **passaram** neste ambiente (git-bash e `MEILI_MASTER_KEY` da CI) |
| WhatsApp e filas (`src/features/integrations/whatsapp`, `src/lib/integrations/whatsapp`, `tests/unit/lib/integrations`, `src/lib/queue`) | `ca8662b68a` | exit 0: **12 arquivos, 59/59**. `whatsapp.service.send.test.ts` 6/6, incluindo os 3 de janela comercial |
| Gitleaks 8.30.1, modo PR (`origin/main..cfddc0c970`, config e ignore da ref) | — | 45 commits: **no leaks found** |
| Gitleaks, regras padrão sem allowlist (`f7580f78e7..cfddc0c970 --first-parent` e `cfddc0c970..ca8662b68a`), mais varredura de diretório dos 16 arquivos resolvidos | — | **no leaks found** |
| PII | diffs de `ca8662b68a` e arquivos resolvidos | só dados sintéticos |
| `test:integration`, `test:e2e`, `build`, `test:architecture` | — | **NÃO EXECUTADOS** (Postgres indisponível; fora do tempo desta rodada) |

## 5. Achados
| # | Classe | Achado |
|---|---|---|
| M1 | — | **Fechado em `ca8662b68a`:** perda dos 3 testes de janela comercial na resolução do merge |
| T1/T2/B1/booking/R-BASE | — | **Fechados** nesta árvore (§1 e §3) |
| G1 | **OBRIGATÓRIO antes de publicar/implantar** | O gate de integração (AGENTS.md §28) não está completo: falta rodar `test:integration` (inclui o B1 e as suítes de RLS/WhatsApp), `test:e2e`, `test:architecture` e `build` em `ca8662b68a` |
| W1 | Observação (pré-existente, nos dois pais) | Nenhum caller de produção passa `enforceBusinessWindow: true`: a trava de janela comercial do WhatsApp (ONDA-022/P1-01b) existe e está testada, mas **não está ligada** em nenhum fluxo automatizado. Se a cadência já aplica a sua própria `businessWindow` antes do dispatch, o impacto é baixo. Recomendo um handoff ao 44-Lola/69-Eli para ligar a flag nos callers automatizados ou registrar que ela é redundante |
| P1 | Processo (desvio formal) | O merge `210ae52358` usou `--no-verify`. Conferido: `core.hooksPath` vazio, sem `.husky/`, `.git/hooks` só com `*.sample`, então **nada foi pulado de fato** |
| A6 | Processo | Merge, formatação e testes são de autoria do 00, com co-autoria Claude (mesmo runtime do auditor), em código de vários domínios, por ordem humana. Requer registro humano da exceção |
| F1 | OPCIONAL (pré-existente na `main`) | 27 arquivos da `main` estavam fora do formato do biome 2.6.8 (corrigido aqui em `cfddc0c970`) |

## 6. Decisão
**APROVADO COM RESSALVAS** — válido exclusivamente para `ca8662b68a96a68d09e77b94f45dec65fc58b7ac`. Este é o SHA recomendado para a homologação da ONDA-025 e substitui `f7580f78e7`.

O merge com a `main` foi feito sem perder mudanças não conflitantes:
- a única perda que encontrei (os 3 testes de janela comercial) está corrigida;
- T1, T2, B1 e booking estão resolvidos na árvore;
- `tsc`, lint e `format:check` (CI) estão verdes;
- `test:unit` completo deu 8737/8738, com 1 skip declarado e 0 falhas;
- o Gitleaks está limpo.

Condições:
1. **G1 (obrigatório antes de publicar/implantar):** `test:integration` (com Postgres; inclui o B1), `test:e2e`, `test:architecture` e `build` verdes em `ca8662b68a`. Uma falha reabre este parecer.
2. **A6/P1:** registro humano da exceção de autoria e runtime e do `--no-verify` formal.
3. **W1:** handoff recomendado (não bloqueante para esta entrega).

Este parecer não autoriza merge, push nem deploy.
