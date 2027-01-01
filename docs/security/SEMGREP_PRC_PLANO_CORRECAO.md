# Semgrep PR-C — plano de correção do inventário (baseline + gradual)

Decisão do Marcelo (2026-12-11): regras próprias bloqueantes só para achado novo
(baseline fechado no workflow: merge-base HEAD x `origin/main` em PR/dispatch
(`base.sha` velho contava achado da main nova como novo — CI do #785), `before`
no push — nunca a ponta da main) + supressão pontual gradual.
Baseline não é anistia: este plano tem dono e prazo por categoria, contados do merge
do PR-C. Revisão mensal do inventário: Agente 99 (Vito) + Agente 13 (Nilo); contagem
que não cair no prazo volta ao Agente 00 como bloqueio, não como renovação automática.

Inventário na calibração (2026-12-11, escopo do workflow): 54 achados =
42 bypass (41 em `src/` + `scripts/tmp-verify-user.ts`), 6 unsafe, 6 organizationId
(correção do Nilo no PR #761, zera após merge), 0 prisma. +1 bypass legítimo de
worker entrou na main pelo #746 (`followUp.worker.ts`, `withTenantContext`) —
inventário da categoria B passa a 16, total 43.

> Recontagem 2026-12-13 (semgrep 1.189.0, `--timeout 0`, escopo do workflow, regra
> `birthub.no-bypass-rls-outside-allowlist`): 42 em `adab06b0` (41 em `src/` + `tmp-verify-user.ts`) e
> 41 após o item F (só `src/`). Os mesmos 41 arquivos em `src/` já constavam em `4d93cdba` (PR-B,
> anterior ao #746): `followUp.worker.ts` já tinha o site de bypass antes do #746, então o "+1 / total 43"
> acima não aparece na contagem do scan. A soma da tabela abaixo (F+E+A+C+D+B = 1+4+10+7+5+15) é 42
> antes do item F; a categoria B está em 15, não 16.

## Política de supressão
`nosemgrep` pontual **só** para falso positivo comprovado ou exceção aprovada pelo
13+99, sempre com categoria+model+motivo+dono na linha. Achado verdadeiro se corrige
ou entra neste plano — nunca se suprime. Exclusão por pasta (blanket) proibida.

## Plano por categoria
| Categoria | Sites | Dono | Prazo (pós-merge PR-C) | Destino |
|---|---|---|---|---|
| F. Script temporário que escreve sob bypass (`scripts/tmp-verify-user.ts`) | 1 | 99 + 14 | 7 dias | **Removido em 2026-12-12** (item F fechado) |
| E. Repositórios/rotas pontuais (signature, crm360, booking×2) | 4 | 13 + donos | 30 dias | Revisar um a um contra `BYPASS_RLS_ALLOWED_MODELS`; supressão pontual aprovada ou correção |
| Unsafe: DbHandle legado outbound (`db.ts:33/45`) | 2 | 43 (Amon) + 13 | 30 dias p/ decidir, 60 p/ executar | Migrar p/ runInTransaction ou allowlist nomeada com prazo |
| Unsafe: dbRoleCheck SQL constante (`:78/84`) + scripts (preflight, seed-video) | 4 | 90/13, 14 | 30 dias | Allowlist nomeada com motivo ou correção pontual |
| A. Auth pré-tenant/sessão | 10 | 96/97 + 13 | 60 dias | Supressão pontual aprovada por site ou helper governado único |
| C. Webhooks/integrações resolvendo tenant | 7 | 50 (Atlas) + 13 | 60 dias | Idem, por integração |
| D. Bootstrap/infra | 5 | 90 + 13 | 60 dias | Idem |
| B. Workers/jobs cross-tenant | 15 | donos dos jobs + 23/13 | 90 dias | Helper governado de varredura cross-tenant (revisão do Nilo antes de virar padrão) ou supressão pontual aprovada |
| organizationId da requisição | 6→0 | 13 | merge do #761 | Regra já ERROR; baseline protege o existente até o merge |
| ai-voice-load-server (fora do escopo, 4 sites) | — | 60 + 99 | junto do PR-C | Exclusão explícita nomeada em `.semgrepignore` (ferramenta de carga, não produto); entra na revisão mensal com a condição de **nunca ser deployado** |

Categoria B, atualização de 2026-12-14 (item 03/15, Cora 16): o bypass do scanner `followUp.worker.ts` (pré-existente, entrou pelo #746) passou a ser acusado como achado novo pelo baseline ao ser reescrito em lotes keyset no PR #825; supressão pontual justificada na linha (model `Lead` em `BYPASS_RLS_ALLOWED_MODELS`, select enxuto, trabalho por lead em contexto de tenant), dono 16 + revisão 13/99, revisão até 2027-03-14 junto do helper governado da categoria B. Não é baixa do inventário: o site segue contado até o helper existir.

Categoria B, atualização de 2026-12-12: a leitura só dos ids de `Organization` sob bypass (descoberta
de tenants) passou a ser exceção nomeada na própria regra, com fixtures `ok`/`ruleid`. Depende da
revisão do Nilo (13). As demais leituras sob bypass dos workers continuam no inventário.

## Pré-condições de publicação do PR-C
1. ~~PR #757 (regras) e PR #755 (pin `semgrep/semgrep:1.189.0`) mergeados~~ — cumprido
   em 2026-12-11 (merges 13f44187 e 7d638b97); lote rebaseado sobre a main atual.
   Nota: baseline em `workflow_dispatch` rodando na própria main é vácuo (merge-base =
   HEAD) — o gate vale em PR e push; dispatch é só conferência manual.
3. G4 do Silas no SHA exato deste lote + revisão do Nilo nas exclusões.
4. Required check `Semgrep SAST` nas settings só depois do merge (ação humana),
   quando o `continue-on-error` já tiver saído.
