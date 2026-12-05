# HANDOFF — NP-O03-S01 · Lotes auditados (consolidação Git / preservação)

- **Missão:** B360-MISSAO-NEXUS-PRIME-001 · Onda NP-O03-B (consolidação Git e preservação)
- **Slot:** NP-O03-S01 (Lotes auditados) — papel funcional; owner Git: Agente 94 (Tess); auditoria: Agente 09 (Silas)
- **Modo:** LEITURA — zero mutação Git executada (somente `rev-parse`, `log`, `branch -a`, `worktree list`, `diff --name-only`, `merge-base`, `ls-tree`, `cherry`)
- **Data da referência:** 2026-12-04
- **Repo:** `D:\Github\Birthub-360` — checkout principal em `onda-037-catalogo-21-c1` @ `4a0c45071a` (não inspecionado via `git status`; análise por refs)
- **Base de comparação:** `origin/main` = `1aaebb82bc86bbafe7c1104cb9ddc3c7b14da2b3` (confirmado por `rev-parse`; igual ao reportado no pacote)
- **Fontes:** `S01_lotes-auditados.txt`, `.agents/ESTADO_ATUAL.md` (até 2026-12-03), `.agents/reviews/09-parecer-ONDA-035-PEND140.md`, `09-silas-parecer-onda035-preservacao-pend140-20261129.md`, `09-parecer-CONSOLIDACAO-04b6bd956b-20261204.md`, `.agents/runs/20261130-onda-035-preservacao-final-relatorio.md`

---

## 1. Preflight / baseline

- `origin/main` local ref = `1aaebb82bc` ✅ (bate com o contexto reportado; **sem fetch** — pode haver drift remoto não verificado).
- Nenhuma ref `origin/onda-035/*` existe → as 14 branches `onda-035/*` são **100% locais** (risco de perda até push autorizado — já registrado no parecer 09).
- `integracao/onda-8` também é **local-only** (sem `origin/integracao/onda-8`).
- Worktrees `onda-035-*` existem em `D:\Github\Birthub-360-worktrees\` (14 temas; método `--no-checkout`+`read-tree`, armadilha documentada — não executar `add -A`/`reset --hard` nelas).

## 2. ONDA-035 — 14 branches temáticas (PEND-140)

Parecer 09 vigente: **`09-parecer-ONDA-035-PEND140.md` → APROVADO_COM_RESSALVAS** (2026-11-29; 15 commits, 339 paths = manifesto+lock, zero deleções, sem segredos reais; ressalvas M05/M06 e dependência de deliberação para `dados-migracoes`).

**Base comum:** `2f7feeaa2c` — NÃO é ancestral de `origin/main`; a linha diverge: base está **11 commits à frente / 1.196 atrás** de `origin/main`. `git cherry` mostra 10 commits `+` (patch não encontrado em main) e `2f7feeaa2c` `-` (equivalente). Ou seja: cada branch `onda-035/*` carrega esses 11 commits de base + 1–2 commits de tema (por isso `ahead=12–13`).

**Confronto SHA aprovado × cabeça atual:** todas as 14 heads são **IDÊNTICAS** aos SHAs auditados pelo 09 — **zero drift, zero commits novos não auditados**.

| Branch | HEAD (=SHA aprovado) | Commits tema | Paths tema | Paths que diferem de `origin/main` | Classificação | Recomendação |
|---|---|---|---|---|---|---|
| `onda-035/crm-cadencias` | `c3d7d707c0` | 1 | 26 | 9 | EXCLUSIVA (parcial) | Preservar; merge só por deliberação de conteúdo |
| `onda-035/dados-migracoes` | `9b2236451f` | 1 | 2 | **0** | **EQUIVALENTE/SUBSTITUÍDA** — as 2 migrações (`20261120120000_swarm_audit_log`, `20261124120000_add_deletedby_deletereason_4_models`) já existem idênticas em `origin/main` | Candidata a encerramento de destino (BIRTH ZERO); deliberação Squad 10/11 já superada pelo conteúdo em main |
| `onda-035/governanca-agents` | `69cb5d1183` (2 commits: `faf96b0335`+lock) | 2 | 71 | 68 | EXCLUSIVA | Preservar; conteúdo majoritariamente `.agents/` docs — avaliar se já coberto por consolidações posteriores antes de merge |
| `onda-035/ia-voice-hub` | `6483e5d06b` | 1 | 36 | 17 | EXCLUSIVA (parcial) | Idem |
| `onda-035/identidade-visual` | `7a3e497712` | 1 | 65 | 53 | EXCLUSIVA | Idem |
| `onda-035/integracoes-email` | `06d36f07fa` | 1 | 8 | 1 | EXCLUSIVA (quase equivalente) | Verificar o 1 path divergente |
| `onda-035/integracoes-p0` | `ecacbde607` | 1 | 25 | 22 | EXCLUSIVA | Contém código Bitrix/discovery — merge exige diff semântico e gates |
| `onda-035/misc-triagem` | `fc733c23ca` | 1 | 17 | 8 | EXCLUSIVA (parcial) | Triagem residual |
| `onda-035/mobile-pwa` | `3bf0b31557` | 1 | 3 | **0** | **EQUIVALENTE** — 3 arquivos de teste já idênticos em main | Candidata a encerramento de destino |
| `onda-035/privacidade-whatsapp` | `0ad803184c` | 1 | 9 | 7 | EXCLUSIVA | PII/opt-out — merge exige revisão LGPD |
| `onda-035/prospeccao-outbound` | `e66dc2103b` | 1 | 10 | 7 | EXCLUSIVA (parcial) | Idem |
| `onda-035/saneamento-homologacao` | `f153845b79` | 1 | 20* | 11 | EXCLUSIVA (parcial) | *20 paths vs 16 no parecer (inclui lock/paths adjacentes) |
| `onda-035/security-suite` | `9e51b25387` | 1 | 20 | 5 | EXCLUSIVA (quase equivalente) | Verificar 5 paths divergentes |
| `onda-035/ux-produto` | `cbfae1d907` | 1 | 31 | 29 | EXCLUSIVA | Landing/dashboards — risco de conflito com trabalho AURORA UNITY |

> Nota metodológica: "diferem de main" = `git diff --name-only origin/main <branch> -- <paths-tema>` não-vazio (inclui paths ausentes em main e paths cujo conteúdo evoluiu em main). Não é prova de conteúdo exclusivo bit-a-bit; para merge real, BIRTH ZERO/Tess devem rodar diff semântico por path.

## 3. Lotes de preservação ONDA-035-final (19 branches `*-preservacao` / `preservacao/*`)

Relatório: `.agents/runs/20261130-onda-035-preservacao-final-relatorio.md`. Todas as 19 branches existem localmente e os HEADs **batem com os SHAs registrados** no relatório — zero drift.

| Branch | SHA | ahead/main | Conteúdo | Classificação / recomendação |
|---|---|---|---|---|
| `preservacao/main-checkout-20261130` | `ad374e0cd1` | 13 | 202 arquivos do checkout sujo (docs `.agents`, fix tenant-scope) | EXCLUSIVA — preserva o trabalho não commitado do checkout `onda-037-catalogo-21-c1`; **manter até destinação do checkout** |
| `agente/50-dailyplan-idor-s50-preservacao` | `951edcf7c3` | 2 | 3 arquivos dailyPlan (health gate reprovado na origem) | EXCLUSIVA — código; exige revisão antes de qualquer uso |
| `onda-037/catalogo-21-c1-preservacao` | `268e6c0296` | 12 | MAPA-MODULOS + product-modules rascunho | EXCLUSIVA — ligada à branch ativa do checkout |
| `agente/42-stage-transitions-s40-preservacao` | `8c48215832` | 1 | tsconfig.audit-silas.json | EXCLUSIVA (config de auditoria) |
| `analyze_merged_worktrees-preservacao` | `8f82243e47` | 1 | 16 scripts forenses | EXCLUSIVA (scripts) |
| `parallel_task_force_worktrees-preservacao` | `077a9440ac` | 1 | 5 docs/runs DEM-20261123 | EXCLUSIVA (docs) |
| `global_birthub_audit_diagnosis-preservacao` | `d186a92281` | 21 | 1 ADR (EC2 vs ECS/EKS) | EXCLUSIVA (doc) |
| `reconstruct_ux_ui_system-preservacao` | `c4e192b281` | 3 | 1 doc de planejamento | EXCLUSIVA (doc) |
| `integracao/onda-8-preservacao` | `001213138d` | 5 | feature-flags.ts + parecer Silas onda-7 | EXCLUSIVA — ver §4 |
| `preservacao/bh-audit-a08` | `a99356a022` | 2 | 9 arquivos (handoffs, observability, testes, migration backfill) | EXCLUSIVA — contém migration; revisar antes de uso |
| `handoff/96-session-password-hash-preservacao` | `545944a2ba` | 21 | handoff doc | EXCLUSIVA (doc de handoff) |
| `onda-021/p2-integracoes-preservacao` | `d824dd7e74` | 13 | 4 workers variantes | EXCLUSIVA (código) |
| `onda-023/p2-cobertura-preservacao` | `485e0acf64` | 14 | `.pilot-stryker-p2` completo | EXCLUSIVA (artefatos regeneráveis — candidato a expurgo futuro) |
| `onda-029/waivers-preservacao` | `2311e62030` | 13 | 2 JSONs npm-audit | EXCLUSIVA (evidência) |
| `onda-034/t02-reativar-integrar-preservacao` | `cf044689bc` | 12 | 5 arquivos (workers, env, whatsapp, shutdown) | EXCLUSIVA (código) — overlap com `handoff/96-session-password-hash` |
| `onda-034/t06-testes-e2e-preservacao` | `7935e08592` | 12 | 1 teste e2e bitrix-webhook | EXCLUSIVA (teste) |
| `preservacao/preview-design-v2` | `91387eab62` | 1 | 14 scripts/screenshots designlab | EXCLUSIVA (assets) |
| `agente/102-celula-01-urlparams-preservacao` | `09ed088ae1` | 6 | 1 run report | EXCLUSIVA (doc) |
| `agente/09-audit-onda3-preservacao` | `d88cbf8f99` | 1 | 9 pareceres Silas | EXCLUSIVA (docs de auditoria) — parecer próprio em `.agents/reviews/09-parecer-AUDIT-ONDA3-PRESERVACAO-d88cbf8-20261202.md` |

**Pendência classe D do relatório (NÃO resolvida por esta missão):** docker-compose com portas expostas, `seed_users.ts` com e-mails reais (PII), anomalias de deleções staged em massa (~12.833 paths) em várias worktrees, worktree `wt-onda-020-seguranca` locked stale. Cabe a BIRTH ZERO/humano.

## 4. Merges aprovados B-03/B-05 e linhas de integração

**B-03/B-05 (bloqueadores legados §3.1 do ESTADO_ATUAL):** ambas as remediações já estão **mergeadas em `origin/main`**:
- PR #485 `29979fab38` "resolucao integral dos bloqueadores criticos P0 (B-01 a B-14)" — confirmado ancestral de `origin/main` (`merge-base --is-ancestor` ✅). Cobre `src/lib/auth/session.service.ts` (B-03) e `prisma/migrations/MIGRATION_ZERO_DOWNTIME_CHECKLIST.md` (B-05).
- Follow-up `f8a1763ab2` "fix(auth): varrer tokens expirados do SessionService… (Onda3-96)" — também em `origin/main` ✅.
- **Não há merge aprovado pendente de B-03/B-05** encontrado. A branch `handoff/96-session-password-hash` @ `ae395c348e` (+20 vs main, 1.196 atrás) contém merges "APROVADO Silas" de ONDA-012/013/014/015 e stub E2E, mas é linha antiga: 49/54 paths-tema diferem de main (main evoluiu). Seu conteúdo documental já foi preservado em `handoff/96-session-password-hash-preservacao`. **Classificação: provavelmente SUBSTITUÍDA — exige verificação de equivalência de patch pelo BIRTH ZERO antes de qualquer destinação; não tocar.**

**`integracao/onda-8`** (local-only, worktree `D:\Github\Birthub-360-resgate-worktrees`): +4 commits sobre base `14656580bf`:
`e6f315b198` fix feature-flags V2/E2E opt-in → `9c91977e96` parecer Silas APROVADO → `d998c57f60` feat resiliência SSR/WebStorage + ciclo convertLead → `564844ee44` parecer complementar APROVADO.
- **Parecer 09 APROVADO vigente** (dois pareceres na própria branch). 40 paths-tema, **13 diferem de `origin/main`** → conteúdo parcialmente equivalente; o delta real exige diff semântico (feature-flags.ts, convertLead, E2E V1/V2).
- `integracao/onda-8-preservacao` @ `001213138d` = onda-8 + 1 commit de preservação (feature-flags.ts + parecer onda-7).
- **Recomendação:** candidata real a integração via Tess, mas SOMENTE após diff semântico dos 13 paths divergentes e novo gate — main avançou 25+ commits desde a base.

**`integracao/onda-3-dem20261123`** (local): +3 commits — fixes a11y C-4 (`24f4360029`), docs queue ownership, parecer Silas `c05b219bee` APROVADO. 8/8 paths-tema diferem de main → **EXCLUSIVA**, pequena e auditada; candidata a cherry-pick/merge delimitado.

**`integracao/consolidacao-dem20261123-candidato`** (local): +3 commits, base `490526d9ba`, **892 commits atrás de main**; apenas 3/16 paths-tema diferem → **SUBSTITUÍDA** na prática (a consolidação real seguiu por `integracao/consolidacao-final` / PR #567). Recomendação: preservar ref, não mergear.

## 5. Outras branches com parecer 09 APROVADO aguardando integração (ESTADO_ATUAL §6)

Confronto SHA aprovado × head atual — **todos idênticos, zero drift**:

| Branch | SHA aprovado=atual | Status |
|---|---|---|
| `agente/99-res045-waivers-trivy` | `041b3aa349` | APROVADO — pacote W-179-01..06 aguarda decisão humana |
| `agente/94-ci-eol-allowghsas` | `f87e32ecea` | APROVADO |
| `onda-003/ci-format-cont-20261129` | `32a3b99ff7` | APROVADO c/ ressalvas vs main |
| `agente/102-candidata-format-tsc-verde` | `c2b93f5c27` | APROVADO só p/ merge c/ main; NÃO publicável isolada |
| `agente/08-res045-waivers-doc-e-auditlog` | `682053575a` | APROVADO c/ ressalva CI Linux |
| `agente/95-res045-dependabot-remediation` | `28a1898c45` | **BLOQUEADO** (aguarda npm ci + gates em runner limpo + OK humano) |
| `chore/onda-020-security-suite-failopen` | `b7d5984d69` | APROVADO 09 (já limpa, ONDA-036) |

`onda-036/saneado-*` (6 branches, SHAs conforme ESTADO_ATUAL §5): branches **aditivas** de `.gitleaksignore` por fingerprint; preservam originais; aguardam Tabela Única de Refs / ONDA-036.

## 6. Dependências e riscos de regressão na integração

1. **Base divergente ONDA-035:** `2f7feeaa2c` não é ancestral de main (11 commits próprios, incluindo docs de governança e fixes de Squad 100). Merge das `onda-035/*` traria esses 11 commits junto — avaliar se são desejados ou se deve-se transplantar só os commits-tema.
2. **`dados-migracoes` e `mobile-pwa` já equivalentes em main** — integração delas é no-op de conteúdo; risco zero, mas confirmar com `git diff` antes de descartar refs.
3. **Sobreposição de paths:** `integracoes-p0`, `privacidade-whatsapp`, `prospeccao-outbound` tocam código de produto (Bitrix, WhatsApp/PII, enrichment) que main evoluiu — merge direto provavelmente conflita; exigem diff semântico + gates (tsc, unit, integration, LGPD review para PII).
4. **`ux-produto`/`identidade-visual`** colidem com domínio AURORA UNITY (UI/tokens) — dependência de coordenação obrigatória antes de qualquer merge.
5. **`integracao/onda-8`** é a única linha local-only com parecer APROVADO e código ainda potencialmente não integrado (feature-flags V2, convertLead, E2E opt-in) — maior candidata real de integração, mas requer diff dos 13 paths divergentes e revalidação (base 25 commits atrás).
6. **PR #567 / `integracao/consolidacao-final` @ `04b6bd956b`:** APROVADO_COM_RESSALVAS pelo 09 (2026-12-04), árvore idêntica a `404667b3c4`; e2e executado: 137 verdes / **27 falhas pré-existentes idênticas à main** (não-regressão); pendências C2/C3 (CI: nome de branch, cota de artefatos, 2 commits Tess sem push `7d8db1e370`/`33ebc5ab45`) e C4 (GHAS, 2 HIGH pré-existentes, SONAR_TOKEN). Ressalvas não autorizam merge.
7. **Classes D pendentes** (docker-compose portas expostas, PII em seed_users, deleções staged anômalas, worktree locked) — bloqueiam limpeza B2b, não merge.
8. **Sem fetch realizado:** `origin/main` local pode estar desatualizado; BIRTH ZERO deve atualizar refs antes de qualquer merge.

## 7. Bloqueios / NÃO VERIFICADO

- Drift de `origin/*` não verificado (proibido fetch neste modo).
- Equivalência semântica (patch-level) dos conteúdos divergentes não computada para todos os paths (custo); classificação baseada em diff de paths — recomendo `git cherry`/diff por path na destinação.
- Estado de PRs remotos (#567 etc.) não consultado (sem rede).
- Contagem "71 arquivos de ruído" da ONDA-035 tem ressalva M05 aberta (30 excluídos nominalmente reconciliados).

## 8. Pedido formal a BIRTH ZERO (sem execução)

1. **Destinação das 14 `onda-035/*`:** recomendo tratar como **lote de preservação auditada** — `dados-migracoes` e `mobile-pwa` candidatas a encerramento (conteúdo já em main); as demais manter refs até decisão de merge por tema ou arquivamento explícito. Nenhuma deve ser mergeada em bloco (base divergente + overlaps de produto).
2. **`integracao/onda-8`:** única candidata a merge real — solicitar a Tess diff semântico dos 13 paths divergentes vs `origin/main@1aaebb82bc` (após fetch) e parecer 09 de delta antes de qualquer merge.
3. **`integracao/onda-3-dem20261123`:** candidata secundária (a11y C-4 + docs, APROVADO) — cherry-pick delimitado viável.
4. **`integracao/consolidacao-dem20261123-candidato`, `handoff/96-session-password-hash`:** provável SUBSTITUÍDA — verificar equivalência e autorizar apenas arquivamento/preservação de ref.
5. **19 branches `*-preservacao`:** manter como refs de preservação; nenhuma mergeável em main sem revisão de conteúdo (várias contêm docs/scripts/PII-adjacentes).
6. **5 branches RES-045 APROVADAS + 6 `onda-036/saneado-*`:** aguardam gates humanos/CI já registrados — fora do escopo de merge imediato.
7. **Aprovação própria:** este relatório é técnico; destinação final, merges e limpezas dependem de BIRTH ZERO + Tess + deliberação humana. Sem GO automático.

**Veredito técnico do slot:** lotes mapeados e confrontados; zero drift de SHA aprovado; nenhuma mutação realizada; integração NÃO executada e NÃO recomendada em bloco.
