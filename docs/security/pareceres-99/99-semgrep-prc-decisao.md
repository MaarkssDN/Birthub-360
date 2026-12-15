# Semgrep PR-C — pacote de decisão: allowlist definitiva + promoção a bloqueante

- Autor: Agente 99 Vito. Revisor: Agente 13 Nilo (revisão pendente deste pacote).
- Estado provado: PR-B publicado no PR #757 (rascunho, head `4d93cdba`, base `9447548d`);
  **CI completo verde conferido ao vivo em 2026-12-11: 22 checks, 19 success, 3 skipped,
  0 falhas** — Semgrep SAST success (fixtures passaram no CI, relatório rodou),
  application gate e SonarCloud success. G4 do Silas APROVADO COM RESSALVAS só modo relatório.
- Contagem calibrada (scan local, escopo do workflow): **54** = 42 bypass (41 em `src/` + 1 em `scripts/tmp-verify-user.ts`), 6 unsafe,
  6 organizationId, 0 prisma. Correção dos 6 organizationId já feita pelo Nilo
  (`7a87a834`, G4 APROVADO COM RESSALVAS, fila de publicação; merge é do Marcelo).
- Este pacote **não edita código**. Decisão de mérito: Marcelo. Execução do PR-C só após
  decisão + revisão do Nilo + G4 do Silas no SHA novo; publicação via Tess; merge Marcelo.

## Decisão 1 — Formato da allowlist de bypass (42 sites)
Categorias reais do inventário (classificação do executor, validar com o Nilo):
- **A. Auth pré-tenant/sessão (~10):** `authenticateToken`, api-keys middleware,
  auth-extra routes (4), bootstrap/auth, voice-hub auth/middlewares, voiceSupervisorSocket.
  Sem tenant conhecido ainda — bypass é o desenho, não desvio.
- **B. Workers/jobs cross-tenant (15):** cadenceRun, forecastSnapshot, jobs do CRM (5),
  bitrixExtractionPurge, agentMemoryCleanup, swarmScheduler, winLoss, landingLeadRetention,
  accountIntelligence, newsMonitor, stagnation-scanner. Varrem organizações e depois
  processam por tenant.
- **C. Webhooks/integrações resolvendo tenant (~7):** birth-voice, coldCall, bitrix
  (webhook/driftScan/syncRules), stripe, threecx.
- **D. Bootstrap/infra (~5):** appServices, ai/budget, ai/turboSearch, outbox prismaRuntime,
  consentChainFactory.
- **E. Repositórios/rotas pontuais (4):** PrismaSignatureRequestRepository,
  PrismaCrmDocumentRepository, booking.routes (2). Revisão do Nilo: são lookups estreitos
  já documentados em `BYPASS_RLS_ALLOWED_MODELS` — desenho, não desvio óbvio; ainda assim
  revisar um a um antes de allowlist.
- **F. Script temporário (1):** `scripts/tmp-verify-user.ts:7` — **escreve** sob bypass;
  remoção, não allowlist. É o site que fecha a conta: 41 em `src/` (A10+B15+C7+D5+E4) + 1 = 42.

Opções:
- **A) Exclusão por pasta/categoria no `.semgrep.yml`** — barato, mas é blanket disfarçado:
  arquivo novo na pasta herda o bypass sem revisão. Contra a ressalva do Nilo.
- **B) Supressão pontual por site** (`// nosemgrep: birthub.no-bypass-rls-outside-allowlist`
  + categoria + model + motivo + dono na linha, exigência da revisão do Nilo) — forte e auditável, custo: tocar 41 sites em arquivos de outros donos
  (handoff por dono, churn, G4 grande). Recomendação do Nilo na revisão: pontual por
  categoria+model.
- **C) Bloquear só achado novo (baseline)** — PR-C roda o scan com comparação contra a main
  (só falha se o PR introduzir bypass/unsafe/orgId novo); os 42 existentes viram dívida
  inventariada sem tocar arquivo alheio. Custo: workflow mais complexo (dona Tess) e a
  dívida antiga não encolhe sozinha.
- **Recomendação do Vito, endossada pelo Nilo: C agora + B gradual.** PR-C bloqueia o novo
  (para de sangrar), categoria E revisada e F removida de imediato, supressão pontual B
  entra por categoria quando o dono tocar o arquivo. A sozinha, não.
  **Desenho fechado do baseline (ressalva do Nilo, pré-condição do PR-C):** fetch-depth e
  base explícitos no workflow (`base.sha` do PR / `before` no push, nunca ponta da main),
  prova negativa controlada (bypass novo avermelha, existente não), e prazo+dono de
  redução da dívida — baseline sem prazo vira anistia.

## Decisão 2 — Promoção regra a regra (critério: zero falso-positivo + destino dos achados)
1. **`no-raw-prisma-outside-tenant-layer` (ERROR, 0 achados): promover já.** Só exclusões
   nomeadas (dono `prisma.ts`, seed). Sem dependência.
2. **`no-organization-id-from-request` (WARNING→ERROR): promover após o merge da correção
   do Nilo** (zera os 6 em `src/`). Antes do merge, bloquear quebraria a main. Pendente
   junto: `scripts/test/ai-voice-load-server.ts` (4 sites) é pulado pelo ignore padrão da
   ferramenta — decidir: (i) fica fora como servidor de carga, **com exclusão explícita
   nomeada** em `.semgrepignore` próprio (ressalva do Nilo: fora só registrado, nunca
   silencioso), ou (ii) entra no escopo com correção/handoff ao dono de voz.
   Recomendação: (i), porque é ferramenta de carga e não produto.
3. **`no-raw-unsafe-query` (ERROR, 6 sites): promover com destino por site** —
   `dbRoleCheck:78/84` SQL constante parametrizado (allowlist nomeada com motivo, dono
   bootstrap/13); `outbound/server/db.ts:33/45` legado DbHandle (decisão do dono outbound:
   migrar p/ runInTransaction como o próprio comentário promete, ou allowlist nomeada com
   prazo); scripts preflight/seed-video (categoria scripts nomeada ou correção pontual).
   Sem destino decidido, promover só o novo (opção C).
4. **`no-bypass-rls-outside-allowlist` (WARNING): não promover inteiro.** Só via Decisão 1
   (C, ou B completo). Promover como está avermelha 42 sites legítimos majoritários e
   ensina o time a ignorar o gate — mascaramento ao contrário.

## Decisão 3 — Required check
Adicionar o contexto **Semgrep SAST** como required na branch protection da main (ação
humana nas settings, via Marcelo), **só depois que o PR-C remover o `continue-on-error`**
(ressalva do Nilo). Sem isso, mesmo bloqueante o job é contornável no merge; antes disso,
travaria PR alheio durante a calibração.
**Pré-condição de pin (ressalva do Nilo):** a imagem `semgrep/semgrep:latest` flutuante
precisa estar pinada (frente da Tess, PR #755 — tag 1.189.0 provada no CI dela) antes de
qualquer promoção a bloqueante; gate bloqueante com ferramenta flutuante avermelha sem
mudança nossa.

## Forma do PR-C (quando decidido)
- Arquivos: `.github/workflows/security-semgrep.yml` (Tess: remove `continue-on-error`,
  `--error` no step custom ou baseline conforme Decisão 1, resumo com contagem por regra —
  ressalva R do G4), `.semgrep.yml` (99: severidades/exclusões decididas **e correção do
  comentário defasado da regra de bypass** — hoje diz "inventário de 55 ocorrências em
  src/", número da era regex; texto correto: "inventário de 42 ocorrências (41 em src/ +
  scripts/tmp-verify-user.ts) em 2026-12-11, padrão AST"), fixtures atualizadas se regra
  mudar. Nenhum `package.json`/lockfile.
- Gates: validate + fixtures 4/4 locais, scan de recontagem no escopo exato, prova negativa
  controlada (violação temporária avermelha, revertida antes do merge), CI do PR verde,
  G4 do Silas no SHA exato, revisão do Nilo nas exclusões. Publicação rascunho via Tess
  pela regra verde+G4; merge só ordem expressa do Marcelo.
- Rollback: reverter o commit volta ao modo relatório; required check removido nas settings
  por ação humana registrada. Nenhum impacto em produto/banco/produção.

## O que o Marcelo precisa decidir (resumo p/ o 00)
1. Allowlist: **C+B gradual (recomendado)**, B completo, ou A.
2. Promover prisma já + orgId pós-merge da correção (recomendado) — ou esperar tudo junto.
3. Destino do DbHandle legado do outbound e do ai-voice-load-server.
4. Required check junto do PR-C (recomendado).
Sem essas decisões, PR-C segue bloqueado e o modo relatório continua — que é o estado
aprovado hoje, não um defeito.
