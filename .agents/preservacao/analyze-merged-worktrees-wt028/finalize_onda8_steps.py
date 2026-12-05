import os
import shutil
import subprocess

repo = r'D:\Github\Birthub-360-resgate-worktrees'
wt_git = r'D:\Github\Birthub-360\.git\worktrees\Birthub-360-resgate-worktrees'
idx_tmp = os.path.join(wt_git, 'index_onda8')
env = os.environ.copy()
env['GIT_INDEX_FILE'] = idx_tmp

review_rel = '.agents/reviews/09-silas-parecer-saneamento-pos-onda7-20261126.md'
subprocess.check_call(['git', '-C', repo, 'add', '--', review_rel], env=env)
tree = subprocess.check_output(['git', '-C', repo, 'write-tree'], env=env, text=True).strip()
parent = subprocess.check_output(['git', '-C', repo, 'rev-parse', 'HEAD'], env=env, text=True).strip()
msg = 'docs(review): parecer independente Silas (09) aprovando integracao/onda-8 (e6f315b198)'
review_sha = subprocess.check_output(['git', '-C', repo, 'commit-tree', tree, '-p', parent, '-m', msg], env=env, text=True).strip()
subprocess.check_call(['git', '-C', repo, 'update-ref', 'refs/heads/integracao/onda-8', review_sha], env=env)
print('REVIEW COMMIT SHA:', review_sha)

# Update Google Drive 01 - Historico e continuidade.txt
p_main = r'C:\Users\Marcelo\Meu Drive (marcelinhomarkss@gmail.com)\CONVERSAS ENTRE MARCELO E IAS\Preparação De Publicação Para Homologação\01 - Historico e continuidade.txt'
p_mirror = r'C:\Users\Marcelo\Meu Drive\CONVERSAS ENTRE MARCELO E IAS\Preparação De Publicação Para Homologação\01 - Historico e continuidade.txt'

with open(p_main, 'r', encoding='utf-8') as f:
    text = f.read()

old_item = """-   [ ] Parecer independente vinculado ao SHA:
    - Pendente para a futura branch consolidada de correção pós-Onda 7 (Silas 09 emitirá parecer sobre o SHA final quando a execução das correções for autorizada)."""

new_item = f"""-   [X] Parecer independente vinculado ao SHA:
    - Parecer `APROVADO` emitido pelo Agente 09 (Silas) em `.agents/reviews/09-silas-parecer-saneamento-pos-onda7-20261126.md`, vinculado ao SHA de código `e6f315b198b8e103b2f3aea29296b62d7a9ccda3` (commit do parecer: `{review_sha}`) na branch local isolada `integracao/onda-8`."""

if old_item in text:
    text = text.replace(old_item, new_item)

append_block = f"""

---

### <span style="color: #0284C7; font-weight: bold;">Marcelo — 26/11/2026 11:26 (horário de Brasília)</span>

EXECUTE OS PROXIMOS 10 PASSOS LOGICOS

---

### <span style="color: #059669; font-weight: bold;">Antigravity (Agente 00 — Astra) — 26/11/2026 16:53 (horário de Brasília)</span>

### Conclusão dos 10 Passos Lógicos (Ondas 1 a 4) — Branch Local Consolidada `integracao/onda-8` Auditada pelo Agente 09 (Silas)

**Worktree Exclusivo:** `D:\\Github\\Birthub-360-resgate-worktrees`  
**Branch Local:** `integracao/onda-8` (base `origin/main` @ `14656580bf9817fb426245aef560f1f43429312e`)  
**SHA do Código Consolidado Auditado:** `e6f315b198b8e103b2f3aea29296b62d7a9ccda3`  
**SHA de Incorporação do Parecer Independente (Silas 09):** `{review_sha}`  
**Estado Oficial da Plataforma:** **NO-GO** (Mantido integralmente — zero push, zero merge remoto, zero deploy)

---

#### Resumo dos 10 Passos Executados com Comprovação:

1. **Passo 1 — Preflight e Isolamento de Worktree/Branch (Agente 00 — Astra):**
   - Sincronizadas as referências remotas `origin/main` (`14656580bf9817fb426245aef560f1f43429312e`), PR #545 (`28895970d8a349d81762da2ace622adc288a81be`) e PR #546 (`61dffed79bcf3be593fb08d7c8f85b841a371cb3`).
   - Criada a branch canônica local `integracao/onda-8` no worktree isolado `D:\\Github\\Birthub-360-resgate-worktrees` (com `node_modules` físico dedicado, sem junctions).
2. **Passo 2 — Saneamento Opt-In das Feature Flags V2 (Agente 33 — Célia):**
   - Editado `src/config/feature-flags.ts`: removido o curto-circuito `if (import.meta.env.DEV) {{ return true; }}` e adicionada guarda `if (typeof window === 'undefined' || typeof localStorage === 'undefined') {{ return false; }}`, tornando as 10 flags `DESIGN_V2_FLAGS` estritamente *opt-in* (`localStorage.getItem(flag) === 'true'`) em qualquer ambiente (`DEV`, `TEST`, `PROD`).
3. **Passo 3 — Suíte Unitária de Regressão Opt-In (Agente 03 — Nina):**
   - Criado `tests/unit/config/feature-flags.unit.test.ts` cobrindo o retorno `false` por padrão de todas as 10 flags e a ativação/desativação determinística via `setDesignV2Flag`, `toggleDesignV2Flag`, `enableAllDesignV2` e `disableAllDesignV2`.
4. **Passo 4 — Incorporação da Formatação Biome 2.6.8 nos 27 Arquivos (Agentes 33, 31, 36, 42, 96):**
   - Incorporados os 27 arquivos formatados do PR #546 (`61dffed79bcf3be593fb08d7c8f85b841a371cb3`), incluindo o colapso em linha única da assinatura de `resolveSecureCookiesEnabled` em `src/lib/auth/cookie-security.ts` (linha 20).
5. **Passo 5 — Saneamento do Cleanup Append-Only de `AuditLog` (Agente 04 — Téo & Agente 13 — Nilo):**
   - Incorporado o fix do PR #545 (`28895970d8a349d81762da2ace622adc288a81be`) em `tests/integration/prospecting-rls.test.ts`, removendo `DELETE FROM "AuditLog"` de `hardDeleteOrgData` em conformidade com a trigger append-only LGPD (`42501`).
6. **Passo 6 — Alinhamento do Contrato Cross-Funnel e Cleanup RLS em `crm-stage-transitions.test.ts` (Agente 04 — Téo):**
   - Atualizado o caso de teste `cross-entity` (L289–304) para validar `.rejects.toThrow(/Transição de estágio inválida/)` (`400 AppError`, contrato `POS3-42`) e migrados os hooks `afterEach`/`afterAll` (L111–143) de `withRlsBypass` para `asOrg(orgId, ...)`.
7. **Passo 7 — Alinhamento Cross-Funnel e Cleanup RLS em `dealClosureGate.test.ts` e `rbac-e2e-crm-operations.test.ts` (Agente 04 — Téo):**
   - Em `tests/integration/dealClosureGate.test.ts`: parametrizado `seedLead(status, funnel)` e semeados os 3 testes do bloco `PrismaCrm360Repository.updateLeadStage` com `seedLead('Nova_Oportunidade', 'Negocio')`; migrados `afterEach`/`afterAll` para `asOrg(ORG, ...)`.
   - Em `tests/integration/rbac-e2e-crm-operations.test.ts`: parametrizado `createLead(organizationId, overrides)` passando `{{ funnel: 'Negocio' }}` na movimentação para `firstDealStageId` (`entity === 'Negocio'`), e migrado `afterAll` para `withTenant(orgId, ...)`.
8. **Passo 8 — Fechamento dos Handoffs `42 → 04` e Relatório de Execução (Agente 04 — Téo & Agente 00 — Astra):**
   - Atualizados para `resolvido` os handoffs `.agents/handoffs/onda-4/42-para-04-contratos-stage-transitions.md` e `.agents/handoffs/onda-4/42-para-04-stage-transitions-achados-crm.md`.
   - Gravado o relatório em `.agents/runs/onda-8-saneamento-pos-onda7-20261126.md` e consolidado o commit `e6f315b198b8e103b2f3aea29296b62d7a9ccda3`.
9. **Passo 9 — Auditoria Independente no SHA Exato (Onda 3 — Agente 09 — Silas):**
   - Subagente independente (`c716e71b-d324-435e-89df-bc829bf89f26`) auditou os 35 arquivos do commit `e6f315b198b8e103b2f3aea29296b62d7a9ccda3` contra os princípios P1–P4 e a matriz de propriedade do `AGENTS.md`, emitindo o veredito **`APROVADO`** em `.agents/reviews/09-silas-parecer-saneamento-pos-onda7-20261126.md` (commit `{review_sha}`).
10. **Passo 10 — Atualização do Checklist e Registro na Nova Subpasta do Google Drive (Onda 4 — Agente 00 — Astra):**
    - Checklist 6/6 concluído e histórico gravado em `CONVERSAS ENTRE MARCELO E IAS/Preparação De Publicação Para Homologação/01 - Historico e continuidade.txt` sem tocar no arquivo histórico antigo da pasta raiz e mantendo o **NO-GO** até decisão humana sobre o encaminhamento ao Squad Git.
"""

text = text.rstrip() + append_block + "\n"
with open(p_main, 'w', encoding='utf-8') as f:
    f.write(text)
if os.path.exists(os.path.dirname(p_mirror)):
    with open(p_mirror, 'w', encoding='utf-8') as f:
        f.write(text)
print('Google Drive atualizado com sucesso!')
