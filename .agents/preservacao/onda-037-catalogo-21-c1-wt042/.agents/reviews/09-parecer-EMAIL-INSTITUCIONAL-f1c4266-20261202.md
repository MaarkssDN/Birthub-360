# PARECER 09-SILAS — `chore/email-institucional` @ `b883462b0b` (e-mail institucional + dados de demonstração no seed e nos testes)

Auditor (Agente 09): Silas — sessão Claude Code (desktop).

Autor: Agente 00 (commits `MaarkssDN`), por ordem humana. As decisões humanas sobre E1 e E3 ("pode trocar por dados de demonstração") foram repassadas pelo 00.

Hash auditado: **`b883462b0b`**. Cadeia: `024f208f3a` (APROVADO COM RESSALVAS) → `f1c4266443` → `519b4d41e3` → `f1b2b17fd2` → `b883462b0b`. Este parecer substitui as versões anteriores; o nome do arquivo foi mantido. Qualquer alteração depois de `b883462b0b` invalida o review.

Data: 2026-12-02 · Regime: somente leitura. **Nenhum endereço ou nome pessoal é reproduzido neste parecer**; os valores aparecem mascarados.

## 1. `f1c4266443` — troca do e-mail pessoal do fundador (14 arquivos, +20/−20)
| Verificação | Resultado |
|---|---|
| Escopo | `.env.example`, `SECURITY.md`, `docs/security/runbooks/INCIDENT_RESPONSE.md`, `seed_users.ts`, `create-auth.ts`, `create_admin_user.ts`, `recreate-account.ts`, `scripts/{create-user-marcelin,create-user-marcelin-all-roles,verify-marcelin,seed-team}.ts`, `scripts/capture-visual-audit-authenticated.cjs` e 2 docs `.agents/` |
| Diff é só troca de endereço | linhas −/+ normalizadas (todo e-mail virou `<EMAIL>`): **idênticas**. 20× `m***@gmail.com` virou `marcelo@birthub360.online` |

## 2. `519b4d41e3` — E1 e E3 (14 arquivos, +24/−24)
| Verificação | Resultado |
|---|---|
| E1: 12 arquivos `.agents/` | linhas −/+ normalizadas: **só troca de endereço** (16 linhas). O e-mail de autor `m***@gmail.com` virou o institucional. **8 dos 12 arquivos são pareceres em `.agents/reviews/`** (propriedade do Agente 09): a mudança é **só** no endereço de autoria citado; vereditos, SHAs e evidências estão intactos. Ciência registrada pelo 09; feita por ordem humana |
| E3: `seed_users.ts` | os 4 usuários com nome e e-mail reais (`M***`, `K***`, `J***` @birthhub360.com.br e `M***` @birthub360.online) viraram **Admin, Closer, SDR e Gestor Demo** `@demo.birthub360.online`. As env vars foram renomeadas de `SEED_PASSWORD_*` para `SEED_PASSWORD_DEMO_*`, **sem referência remanescente** aos nomes antigos (`git grep`). Nenhuma senha literal (o seed gera senha aleatória) |
| E3: `scripts/seed-team.ts` | o admin padrão virou "Admin Demo" / `admin@demo.birthub360.online`, ainda configurável por `ADMIN_EMAIL`/`ADMIN_NAME` |
| Os 2 e-mails pessoais (gmail) | `git grep -ciF` na árvore `519b4d41e3`: **0 e 0 ocorrências** ✔ |
| Quebras de linha | contagem de `\r` antes e depois nos 28 arquivos dos dois commits: **nenhuma mudança** ✔ |
| Segredos | Gitleaks 8.30.1, regras padrão: `024f208f3a..f1c4266443` **no leaks found** (o delta `519b4d41e3` só troca literais de nome e e-mail) |
| Código | só literais de string e nomes de env var lidos pelo próprio `seed_users.ts`; sem impacto em `src/` |

## 2b. `f1b2b17fd2` — E4 e E5 (3 arquivos, +11/−11)
| Verificação | Resultado |
|---|---|
| `userMapping.test.ts` | nomes reais (`J*** R***`, `J*** R*** D***`) viraram fictícios (Sérgio Dias, Sérgio Ricardo Dantas); o e-mail gmail pessoal de fixture virou `sergio.pessoal@example.com`; os e-mails corporativos reais viraram `sdr@demo.birthub360.online`. **Os casos de teste foram preservados**: acento e sem acento, espaço duplo, homônimos ambíguos (devolve `null`) e precedência do e-mail sobre o nome |
| `access-policy.test.ts` | a entrada de normalização virou ` Sdr@Demo.Birthub360.online ` → `sdr@demo.birthub360.online`; o teste de caixa e espaço foi mantido |
| `scripts/seed-team.ts` | comentário corrigido para "e-mail pessoal de um colaborador" (**E5 fechado**) |
| Execução (worktree do auditor `audit-09-213562c`, detached em `f1b2b17fd2`, health APROVADO, lockfile `1f0772a4c1`) | `userMapping.test.ts` **9/9**; `tests/unit/config/access-policy.test.ts` **3/3**; `biome lint` e `biome format` nos arquivos: **sem correções** |
| Remanescentes | os 2 corporativos reais que saíram do seed (`j***@`, `k***@`) e o gmail de fixture: **0** na árvore. Gitleaks `024f208f3a..f1b2b17fd2` (3 commits): **no leaks found**. Quebras de linha preservadas |
| Fixtures `@birthhub360.com.br` restantes | **prenomes genéricos sem sobrenome ou papéis** (`ana@`, `bruno@`, `bruno.vendedor@`, `carla@`, `outro@`, `o@`, `sdr@`, `gestor@`, `comercial@`, `vendedor@`, `admin@`, `user1@`…), usados como fixtures em `commercial-intelligence`, `userMapping` e e2e. **Aparentam ser fictícios** (padrão de fixture); a confirmação definitiva de que não correspondem a colaboradores reais é humana |

## 2c. `b883462b0b` — E6 (1 arquivo, +1/−1)
- `tests/unit/config/access-policy.test.ts:9`: o endereço corporativo antigo com o nome completo do fundador virou ` ADMIN@DEMO.BIRTHUB360.ONLINE `. Mesmo caso de teste (caixa alta e espaços; espera `true` para qualquer e-mail válido).
- Ocorrências restantes desse endereço: **0**. Quebras de linha preservadas.
- Worktree do auditor detached em `b883462b0b` (health APROVADO): `access-policy.test.ts` **3/3**; `biome lint` sem achados.
- Gitleaks `f1b2b17fd2..b883462b0b`: **no leaks found**.

## 3. Ressalvas
- **E2 (registro):** os endereços e nomes antigos **permanecem no histórico do git**. Não há reescrita de histórico (proibida).
- **E4: fechado em `f1b2b17fd2`** (§2b). **E6: fechado em `b883462b0b`** (§2c). Registro do estado anterior: `tests/unit/config/access-policy.test.ts:9` ainda usa o endereço corporativo antigo **com nome completo do fundador** (`M***.N***@birthhub360.com.br`, em caixa alta) como caso de normalização. É dado do próprio fundador: trocar pelo institucional ou por um endereço demo, a critério dele.
- **E5: fechado em `f1b2b17fd2`.**
- Os scripts `create-user-marcelin*.ts`, `create-auth.ts`, `create_admin_user.ts`, `recreate-account.ts` e `verify-marcelin.ts` mantêm o e-mail **institucional** da conta real do fundador, por ordem humana anterior: aceito.
- **Propriedade:** `SECURITY.md`, `.env.example`, runbook, seeds e `.agents/reviews/**` têm donos distintos (99, 14, 94, 09). A alteração é por ordem humana, mínima e textual.

## 4. Decisão
**APROVADO COM RESSALVAS** — válido exclusivamente para **`b883462b0b`**. É o SHA recomendado como **primeiro merge da consolidação**.

Os dois e-mails pessoais foram removidos 100% da árvore, o seed usa só dados de demonstração explícitos (§25, B-06), o diff é só textual, as quebras de linha foram preservadas e o Gitleaks está limpo.

E4, E5 e E6 estão fechados; E2 (histórico do git) fica como registro. Os fixtures genéricos (`ana@`, `bruno@`…) foram mantidos como fictícios por decisão humana.

Este parecer não autoriza merge, push nem deploy.
