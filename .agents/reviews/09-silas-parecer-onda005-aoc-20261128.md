# Auditoria Independente — Agente 09 (Silas)
## Missão AOC-PREP-01 — Mapeamento de linhagem do B360-AI-OPERATIONS-CENTER

**Data:** 2026-11-29 (execução 2026-11-28 ~19h–03h UTC)
**Escopo auditado:** refs `wave/p0-saneamento-auth-preflight` (f56bd6e), `wave/p0-hardening-audit` (e025618, 71ef2a1), `wave/p0-verdict-binding` (bf63047), `candidata/p0-consolidada` (c2c5811), `origin/main` (18b2065) em `D:\Github\BIRTHUB-360-AI-OPERATIONS-CENTER`.
**Modo:** read-only sobre o repo (git archive para %TEMP%; zero escrita em branches/working tree). Documento de proposta em `.agents/plans/PROPOSTA-LINHAGEM-AOC.md`.

---

## Verificações realizadas

### 1. Topologia e ancestralidade
- ✅ `git merge-base origin/main f56bd6e` → **vazio**: históricos **não relacionados**. Confirmado: `origin/main` = 12 commits (linhagem de autenticação modular); `wave/*` = 6 commits desde `8920fca Initial commit`.
- ✅ `c2c5811` é merge real com pais `bf63047` + `71ef2a1` (ambos filhos de `e025618`, que por sua vez descende de `f56bd6e`). A candidata **já consolida as duas frentes** `wave/p0-*` — resolve a ambiguidade de SHA pendente desde ONDA-005-T03/T06/T08.
- ✅ `bf63047` e `71ef2a1` são implementações **paralelas e não equivalentes** da mesma feature (veredito↔auditor designado + POST /api/audits): `git diff bf63047 71ef2a1` ≠ vazio; `bf63047` toca `contracts.ts` e `operationsEngine.test.ts` que `71ef2a1` não toca.

### 2. Resolução do merge c2c5811
- ✅ `git diff c2c5811 bf63047` = apenas `docs/DECISAO_RELEASE_P0_20261128.md` (+46) e `p0.hardening.test.ts` (+60). Ou seja, a árvore do merge ≈ implementação de `bf63047` + documentação e testes adicionais de `71ef2a1`. Nenhuma funcionalidade de `71ef2a1` foi perdida de forma oculta — as diferenças de `server.ts`/`contracts.ts` entre as duas eram implementações alternativas do mesmo contrato, e preval eceu a de `bf63047`.
- ⚠️ Ressalva: a escolha de `bf63047` como base de resolução foi uma decisão de merge já tomada (ONDA-019); este parecer a **endossa** porque ambas as frentes foram auditadas (T01 APROVADO_COM_RESSALVAS sobre e025618+71ef2a1) e a suíte consolidada passa integralmente.

### 3. Diff auth/RBAC `origin/main` × `c2c5811`
- ✅ Duas arquiteturas incompatíveis, sem código compartilhado: main usa **sessão por cookie** + `API_ROUTE_MATRIX` declarativa deny-by-default + `SqliteKillSwitch` + papéis viewer/operator/admin; c2c5811 usa **token bearer HMAC** com jti/revogação persistente + `requireRole` por rota + papéis ORQUESTRADOR_HUMANO/AGENTE_OPERACIONAL/MOTOR_AUTOMACAO/SERVICO_IA + autorização por objeto (auditor designado).
- ✅ Nenhum arquivo de auth é textualmente comum (`src/server/auth/*` modular × `src/server/auth.ts` monolítico). Merge de conteúdo exigiria reescrever uma das implementações.

### 4. Testes executados por SHA (evidência própria desta missão)
| SHA | Resultado | Método |
|---|---|---|
| `f56bd6e` | 27/27 pass | Evidência ONDA-005-T05 (worktree wt-ONDA-005-t05) |
| `71ef2a1` | 44/44 pass + tsc limpo | Evidência ONDA-005-T01/T05 |
| `bf63047` | 44/44 pass | Evidência ONDA-005-T05 |
| `c2c5811` | **47/47 pass + `tsc --noEmit` exit 0** | `git archive` → `%TEMP%\tmp.3mWfW8blg2`, node_modules replicado (deps idênticas), `npm test` |
| `origin/main` (18b2065) | **82 testes: 76 pass / 6 fail** | `git archive` → `%TEMP%\tmp.aWiN6DLEzT`, `npm ci`, `npm test` |

- ✅ As 6 falhas de `origin/main` são **ambientais Windows**, não defeito de produto: 5× `EPERM: fsync` em `src/server/db.ts:112` (limitação conhecida do Node no Windows) e 1× `ENOENT scandir 'C:\proc\self\fd'` em `app.test.ts:60` (path Linux-only). Esperado verde em CI Linux — recomendo confirmar no runner antes de qualquer decisão.
- ✅ Retificação confirmada: "53 testes" não reproduzível; baseline oficial = 27/44/44/**47**.

### 5. Proposta de linhagem
- ✅ `.agents/plans/PROPOSTA-LINHAGEM-AOC.md` contém tabela branch→SHAs→arquivos→sobreposições, diff auth/RBAC completo e 3 opções de merge com comandos exatos e riscos.
- ✅ Recomendação da proposta: **Opção 1 — ours-merge** (`git merge -s ours --allow-unrelated-histories origin/main` sobre `c2c5811`), que unifica o DAG preservando bit a bit a árvore homologada (47/47). Endossada.

## Parecer

**APROVADO** quanto ao mapeamento e à proposta — com as seguintes condições para o SHA canônico:

1. **Nenhuma operação de merge/push foi executada** nesta missão (read-only cumprido). A Opção 1 proposta exige autorização humana expressa + reauditoria deste merge commit antes da promoção.
2. Antes de promover `c2c5811` (ou o merge resultante) a referência canônica: confirmar que as 6 falhas ambientais de `origin/main` são realmente ambientais (rodar a suíte do main em CI Linux ou WSL) — se alguma for defeito real, reclassificar.
3. Registrar como backlog de port (não bloqueante): `API_ROUTE_MATRIX`/assertApiRoutesGuarded, `preflight/flags.ts`, `SqliteKillSwitch`, `SessionStore` e os 82 testes da linhagem main — features ausentes na linhagem wave.
4. Pendências documentais já conhecidas mantidas: retificar "53 testes", arquivo `?? nul` na raiz do AOC, e-mail pessoal em `migrations/0002_seed_governance_and_indexes.sql` (LGPD), `migrations/*.sql` não referenciados pelo runtime, dívida do revocation store síncrono.

**Auditor:** Agente 09 — Silas (parecer emitido via sessão secundária Devin; auditor ≠ autor das branches auditadas)
