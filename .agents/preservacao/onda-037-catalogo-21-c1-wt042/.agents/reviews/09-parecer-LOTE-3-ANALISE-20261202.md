# PARECER 09-SILAS — Auditoria da ANÁLISE do LOTE 3 (Contratos, filas e runtime)

Auditor (Agente 09): Silas — sessão Devin Desktop, neste chat, por ordem expressa do Orquestrador Humano.
Runtime da Auditoria: Devin (SWE-2 Flash).
Agente Avaliado (ID): 23 — Pina (análise executada em sessão secundária Devin).
Runtime do Avaliado: Devin.
Onda/Branch: INTEGRACAO-LOTES-20261202-AGENTE00 · LOTE 3 (etapa 01, pré-integração).
Objeto auditado: `.agents/runs/20261202-lote-3-analise.md` (cópia Desktop idêntica — `diff` sem diferenças).
Base: `integracao/onda-025-main` @ `ca8662b68a`.
Missão: `.agents/handoffs/00-para-09-auditoria-analise-lote-3-20261202.md` · Lock: `.agents/MISSAO_ATIVA-AGENTE-09-20261202-LOTES.md`.
Data: 2026-12-02. Regime: somente leitura (refs); nenhum código editado, nenhum merge, nenhum push.
Escopo: SOMENTE a análise do Lote 3. Nada aqui aprova o SHA integrado — a etapa 04 usa `04-PROMPT-SILAS-AUDITORIA.txt`.

## Veredito por branch

| branch | HEAD | veredito do auditor | classe confirmada/corrigida |
|---|---|---|---|
| `onda-034/t03-contratos` | `44305ba668` | **CONFIRMADO** | ENTRA |
| `onda-034/t04-consolidar` | `65d6e531f3` | **CONFIRMADO** | ENTRA |
| `harvest/044-b-onda034-t02-schedulers` | `49333b3406` | **CONFIRMADO** | ENTRA |
| `onda-022/pend135-whatsapp-consent` | `62b120b038` | **CONFIRMADO COM CORREÇÃO DE EVIDÊNCIA** | ENTRA (a classe "ENTRA COM PARECER" é mais conservadora que o necessário — ver D2) |

**Decisão global sobre a análise: APROVADO COM RESSALVAS** — tabela, SHAs, contagens, conflitos e categorias estão corretos; duas imprecisões documentais (D1, D2) não alteram nenhuma classificação, mas devem ser corrigidas por adendo no relatório antes da integração.

## Verificações executadas (todas refeitas por mim, não confiadas)

| # | Verificação | Resultado |
|---|---|---|
| 1 | SHAs e ancestralidade | ✅ `git rev-parse` = HEADs declarados nos 4; `merge-base ca8662b68a <branch>` = `2f7feeaa2c` nos 4 |
| 2 | `git cherry -v ca8662b68a <branch>` | ✅ t03 +2/−0 · t04 +4/−0 · schedulers +1/−0 · pend135 +5/−1. O "−" é `d9ea45cefe` (style-only, 1 arquivo, +1/−5) — equivalência por patch-id confirmada pelo próprio cherry e, independentemente, pelo parecer `09-parecer-ONDA-022-P2-e7f5dd9-20261201.md` (`patch-id ff572cf7…` = base `90eec7a5a7`) |
| 3 | `git merge-tree --write-tree` | ✅ t03: 2 conflitos add/add (`offlineSync.idempotency.test.ts`, `sync.test.ts`) · t04: 3 conflitos content (`cnpj.util.ts`, `enrichment.service.ts`, `cnpj.service.ts`) · schedulers: **zero** · pend135: 5 arquivos em conflito — **4 content** (`whatsapp.service.ts`, `whatsappMessage.service.ts`, `optout.service.ts`, `baileys.client.ts`) + **1 add/add** (`whatsapp.service.send.test.ts`) |
| 4 | `--stat` dos diffs | ✅ idêntico ao relatório: 8 arq +809/−27 · 15 arq +166/−36 · 4 arq +46/−0 · 27 arq +2425/−87 |
| 5 | Worktrees citadas | ✅ `onda-034-t03`, `onda-034-t04`, `onda-022-pend135`: `status --porcelain` vazio, HEADs = SHAs declarados. Nada não commitado |
| 6 | Cópia Desktop do relatório | ✅ byte-idêntica a `.agents/runs/20261202-lote-3-analise.md` |
| 7 | Gitleaks 8.30.1 nos 4 ranges `ca8662b68a..<branch>` | ✅ **no leaks found** nos 4 (re-executado nesta sessão) |
| 8 | PII em fixtures | ✅ só valores sintéticos: `*@example.com`, `fake-jid@s.whatsapp.net`, `+55119…`/`+551100…` de teste, `ical-1@google.com` (UID de calendário). Nada nos outros 3 ranges |
| 9 | Governança / congelamento | ✅ `02-ACEITE-LIBERACAO.md` preenchido e assinado pelo Orquestrador Humano; descongelamento restrito a `onda-034/t03`, `t04` e `harvest/044-b-…-schedulers`. `git for-each-ref`: as demais refs `onda-034/*` congeladas (`t02-reativar-integrar`, `t02-…-preservacao`, `t06-testes-e2e`, `t06-…-preservacao`) **não** foram arrastadas |

## Cobertura de pareceres (verificação 4 do handoff)

| branch | parecer citado no relatório | cobertura real verificada |
|---|---|---|
| t03 `44305ba668` | ONDA-034-orfaos | ✅ `09-parecer-ONDA-034-orfaos.md` lista os 2 SHAs exatos (`e41631fdf6`, `44305ba668`), veredito APROVADO COM RESSALVAS (testes não executados — limitação declarada) |
| t04 `65d6e531f3` | ONDA-034-orfaos | ✅ mesmo parecer lista os 4 SHAs exatos (`b5538a3251`, `ef4841f4ca`, `0e4a18a4e4`, `65d6e531f3`) |
| schedulers `49333b3406` | ONDA-044-HARVEST-6SHAs | ✅ `09-parecer-ONDA-044-HARVEST-6SHAs-20261201.md` cobre o SHA exato, APROVADO (preservação íntegra; wiring atrás de `VOICE_HUB_SCHEDULERS_ENABLED` default off) |
| pend135 `62b120b038` | ONDA-022-P2 `e7f5dd9` + ONDA-035 `0ad803184c` | ⚠️ **cobertura existe, mas não a alegada** — ver D2 |

### D2 — pend135: a justificativa do relatório está errada; a cobertura real é outra (e melhor)

- O relatório afirma "HEAD = +1 commit docs" e "delta vs SHA auditado é docs-only". **Falso.** `git log e7f5dd9a5a..62b120b038` mostra 2 commits: `2f0e73fd67` (**feat**: consentimento opt-in PEND-135 — `whatsappConsent.service.ts` novo +309 ln, rotas, gating em service/dispatchers/webhooks, +921/−17 no total) e `62b120b038` (docs).
- **Porém** o HEAD exato `62b120b038` **possui parecer 09 direto**: `20261201-agente09-reauditoria-leva2-b-backend.md`, Ref 5 — **APROVADO_COM_RESSALVAS** sobre `onda-022/pend135-whatsapp-consent` @ `62b120b038`, auditando exatamente `2f0e73fd67`+`62b120b038` (fail-closed `hasWhatsAppOptIn`, `requireOptInConsent` antes do Baileys, tenancy por `organizationId`, biome limpo).
- Demais elos da cadeia também cobertos: `0ad803184c` pelo `09-parecer-ONDA-035-PEND140.md` (veredito "g"); `4cd9304c04`/`e7f5dd9a5a`/`d9ea45cefe` pelos pareceres ONDA-022-P2 (`e7f5dd9` APROVADO COM RESSALVAS; `4cd9304` foi REPROVADO por formato e **superado** por `e7f5dd9a5a`, que é o commit presente na branch).
- **Conclusão:** a classe correta é **ENTRA** (parecer APROVADO COM RESSALVAS no SHA exato, ressalvas não bloqueantes), não "ENTRA COM PARECER". Mantenho a confirmação da categoria na direção conservadora; o que é obrigatório é corrigir o relatório por adendo, pois a evidência registrada não sustenta a frase "docs-only".
- Ressalvas vigentes do leva2-b (devem acompanhar a integração): (i) `aiPendingAction.service.ts` (`send_whatsapp`/`send_whatsapp_reply` aprovados por humano) **não** carrega `requireOptInConsent` — pendência de decisão; (ii) rota manual `/send` sem opt-in — decisão humana pendente documentada; (iii) testes alegados não executados por limitação de ambiente; (iv) 3 testes de integração WhatsApp **NÃO VERIFICADOS** (Postgres de teste ausente) — herdado do parecer e7f5dd9.

## Decisões humanas do 02-ACEITE — coerência técnica verificada

| decisão | verificação | resultado |
|---|---|---|
| t04: conflito em `cnpj.service.ts` → manter validação fail-closed com dígito verificador da base | `git diff ca8662b68a..65d6e531f3` no arquivo: o branch **remove** `isValidCnpj`/`sanitizeCnpj` e deixa só `length===14`. A base tem `src/lib/integrations/erp/__tests__/cnpj.service.test.ts` (criado por `f501e86759`, **pós** merge-base — por isso ausente na branch) que assevera rejeição de dígito verificador errado | ✅ **Decisão não só coerente como necessária**: aceitar o lado do branch falharia o teste da base e rebaixaria a validação. O conflito deve ser resolvido mantendo o código da base (o `@deprecated` do branch é só comentário) |
| pend135: resolver hunk a hunk preservando `enforceBusinessWindow`, throttle serializado e opt-out STOP da base | Base confirmada: `whatsapp.service.ts:468` (`enforceBusinessWindow`), `:533-538` (`whatsAppAntiBanThrottler.throttle(organizationId)` serializado por org), `optout.service.ts` (expurgo de filas em STOP/SAIR) — todos dentro dos arquivos em conflito | ✅ Coerente: os 4 conflitos content tocam exatamente esses arquivos; resolução deve preservar as guardas da base e acrescentar o opt-in do branch |

## Achados e Pendências

| # | Classe | Achado |
|---|---|---|
| D1 | Documental (menor) | Tabela do relatório: "5 arquivos whatsapp/opt-out/baileys **+ 1 teste**" sugere 6 conflitos. Real: **5 arquivos no total** = 4 content + 1 teste add/add. Corrigir por adendo |
| D2 | Documental (evidência) | Justificativa de cobertura do pend135 factualmente errada ("docs-only"); cobertura real = parecer leva2-b no SHA exato. Corrigir por adendo; classificação inalterada (ver acima) |
| D3 | Ressalva de integração | Colisões cross-onda já diagnosticadas pelo 09 em ONDA-034-orfaos (`cnpj.util.ts` × `onda-035/integracoes-p0`; 3 testes mobile de t03 × `onda-035/mobile-pwa`) permanecem válidas — registrar no relatório de integração do lote e resolver na consolidação |
| D4 | Herdado | Nenhuma branch do lote teve tsc/vitest executados nos pareceres de origem; a validação NVMe do passo 03 é **obrigatória** (enfase: mobile offlineSync/deeplinks, CNPJ/enrichment/Bitrix, `worker-registry-parity`+shutdown, whatsapp consent/opt-out/baileys). Falha `backup-encrypted-verify-crypto` no Windows = AMBIENTE |
| D5 | Governança | Dependência declarada no aceite: integração do LOTE 3 só após LOTE 2 aprovado pelo 09 — permanece bloqueante e não foi objeto desta auditoria |

## Gates do template

- [x] P1–P4 respeitados (análise cirúrgica, sem escrita indevida; worktrees só lidas)
- [x] Propriedade de ficheiros (nenhuma edição; trabalho somente-leitura conforme prompt)
- [x] Segurança/LGPD/tenancy: gitleaks limpo nos 4 ranges; PII só sintética; tenancy do pend135 auditada no leva2-b (`organizationId` em todas as queries)
- [x] Evidências: todas as contagens, SHAs, conflitos e pareceres **re-executados** nesta sessão, não copiados do relatório

## Decisão

**APROVADO COM RESSALVAS** — a análise do LOTE 3 é substancialmente correta e pode sustentar a etapa de integração, condicionada a: (a) adendo corrigindo D1 e D2 no relatório; (b) aprovação prévia do LOTE 2 pelo 09 (dependência do aceite); (c) execução da validação NVMe do passo 03 com os testes de escopo; (d) aplicação das decisões humanas do 02-ACEITE na resolução de conflitos (fail-closed CNPJ; hunk a hunk pend135). Este parecer **não** aprova os SHAs integrados — isso é a etapa 04.

*— Agente 09 (Silas), Auditor Independente. Somente leitura respeitado: nenhum arquivo de código modificado; artefatos escritos: este parecer e o lock de missão.*
