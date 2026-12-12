Auditor (Agente 09): Silas (executado por Muse)
Runtime da Auditoria: Muse
Agente Avaliado: Claude (branch agente/97-prospecting-reconnect-role) — PR #747
Runtime do Avaliado: Claude (Claude Code)
Onda/Branch: agente/97-prospecting-reconnect-role → main
Hash/Commit Auditado: b7af2e9f2054b90464a0ad442cd75c5b1f28e438 (base main@58317116677aa475bae7db07f9e39af6f16b8849; escopo: 2 arquivos, +18/−0)
Parecer: APROVADO

## Arquivos auditados (sha256, 16 primeiros hex)
- `src/features/prospecting/routes/prospecting.routes.ts` — 0201035aedb34a54
- `src/features/prospecting/routes/__tests__/prospecting.routes.test.ts` — 49741a940e8290f5
- `src/shared/middlewares/requireRole.ts` — 5b21eed894b84e9c
- `src/lib/auth/authorization.ts` — b4267a3653cf308f
- `src/bootstrap/routes.ts` — e31da85379c5b322
- `src/features/prospecting/routes/prospecting-tools.routes.ts` — 733452df73fb43c8
- `src/features/prospecting/outbound/server/routes/prospect.routes.ts` — 0f627a2b450da199
- `src/features/prospecting/outbound/server/auth.ts` — 2f61ae0cc92d1cd3
- `src/features/prospecting/services/turboHealth.service.ts` — 7c6f11db770dbee1
- `AGENTS.md` — 3476d931dc936032
- `.agents/MATRIZ_PROPRIEDADE.md` — 67f852672dd5a798

## Verificações de Gate
- [x] P1-P4: mudança mínima e cirúrgica — 1 linha de guarda + 1 comentário na rota, 16 linhas de teste; sem código morto, import órfão (requireRole já era importado, linha 8), log de debug ou TODO no diff.
- [ ] Propriedade: ressalva registrada (O-1) — `src/features/prospecting/**` é do Agente 43 (MATRIZ_PROPRIEDADE.md:67) e a branch é do 97 (RBAC, AGENTS.md:207, dono de `src/lib/auth/**`); nenhuma exceção formal registrada no commit/PR. Não bloqueia: o papel do 97 é exatamente RBAC/B-02 e a demanda DEM-20261211-004 foi atribuída a essa frente; falta só o registro formal da exceção/handoff ao 43.
- [x] Segurança/LGPD/Tenancy: a guarda fecha a lacuna sem abrir outra; sem segredo, PII ou log de credencial no diff; tenancy inalterada (mount com authenticateToken + requireTenant, bootstrap/routes.ts:165).
- [x] Evidências: diff completo via API confere com a descrição do PR (2 arquivos, +18/−0, 1 commit, draft, head/base exatos); CI do SHA obtida via conector (17 success, 2 skipped, 3 in_progress, 0 falhas no momento da leitura). Gates locais NÃO EXECUTADOS (bloqueio de risco de execução — ver abaixo).

## Itens específicos do PR
- requireRole(['ADMIN','GESTOR']) em POST /apollo/reconnect, antes do handler — OK — prospecting.routes.ts:100-102; autenticação/tenant vêm antes no mount (bootstrap/routes.ts:165: authenticateToken, requireTenant, prospectingRoutes), ordem correta; requireRole sem usuário responde 401 e papel insuficiente 403 (shared/middlewares/requireRole.ts:18-32).
- Fonte do requireRole — OK com imprecisão menor no corpo do PR — o middleware vem de `src/shared/middlewares/requireRole.ts` (import linha 8) e delega a hierarquia a `hasRequiredRole` em `src/lib/auth/authorization.ts:52-56` (ADMIN 100 > GESTOR 75 > CLOSER 50 > SDR 40 > VISUALIZADOR 10; desconhecido = 0, fail-closed). Sem RBAC novo, como alegado; só a citação de origem no PR está simplificada.
- Piso consistente com POST /providers/test — OK — prospecting.routes.ts:139-141 usa o mesmo requireRole(['ADMIN','GESTOR']).
- Testes SDR/CLOSER/VISUALIZADOR → 403 sem chamar checkApolloConnection; ADMIN/GESTOR → 200 — OK por leitura — prospecting.routes.test.ts:346-361: mock de `../../services/apollo.service.js` (linhas 61-63), `vi.clearAllMocks()` no beforeEach (141-143), `expect(checkApolloConnectionMock).not.toHaveBeenCalled()` após os três 403 (354) e `toHaveBeenCalledTimes(2)` após os dois 200 (360). O não-chamamento é provado de verdade (mock limpo, asserção antes dos casos permitidos). Ressalva: buildApp (125-139) injeta req.user diretamente, sem authenticateToken/requireTenant — padrão já usado no arquivo e declarado no cabeçalho (linhas 10-12); o contrato testado é o do router, não o do mount.
- Varredura do router alegada — PARCIALMENTE CONFIRMADA — documentadas como intencionais no código: POST /enrich-cnpj (258-261, BrasilAPI gratuita sem chave) e GET/POST/DELETE /saved-searches (554-556, sem custo por chamada; escopadas por organizationId, 485-553). GET /searches/:searchId (612-630) tem comentário de tenancy (608-611), não de intencionalidade de role — leitura escopada por tenant via findSearchExecution. GET /providers (132) NÃO tem comentário de intencionalidade e chama o mesmo getTurboProviderHealth() do /providers/test restrito (que internamente chama checkApolloConnection, turboHealth.service.ts:5-6) — ver DECISÃO HUMANA D-1.
- prospecting-tools.routes.ts (NÃO VERIFICADO pelo autor) — VERIFICADO pelo auditor — rotas faturáveis (/google-places 97, /apollo 120, /hunter 139, /hunter/verify-email 165) têm requireRole(['ADMIN','GESTOR','CLOSER','SDR']); sem requireRole só GET /status (78, booleanos de configuração, comentário 69-77) e as gratuitas sem chave /github (190), /github/profile (206), /news (223), /youtube (239), documentadas como públicas/gratuitas nos comentários. Nenhuma lacuna equivalente à do reconnect.
- outbound/prospect.routes.ts (NÃO VERIFICADO pelo autor) — LACUNA SEMELHANTE ENCONTRADA, fora do escopo — POST /prospect (49-53) usa só heavyAiLimiter + requireAuth, e requireAuth explicitamente "não checa role" (outbound/server/auth.ts:198-200); é rota faturável (Apollo/Google/Hunter) que grava leads, no sistema legado de papéis admin/user. Ver Pendências fora do escopo.
- Regras do repo — OK — branch agente/97-prospecting-reconnect-role, PR em draft, 1 commit sem segredo, descrição bate com o diff (salvo as imprecisões O-2/O-3).

## Evidências reproduzidas (auditor)
- pull_request_read get/get_diff/get_files/get_commits (conector GitHub) → PR #747 aberto, draft, head b7af2e9f2054b90464a0ad442cd75c5b1f28e438, base main@58317116677aa475bae7db07f9e39af6f16b8849, 2 arquivos, +18/−0, 1 commit; diff idêntico ao descrito.
- get_file_contents no SHA exato → arquivos listados acima lidos integralmente nos trechos relevantes (rota, teste, requireRole, authorization, mount, tools, outbound, matriz, AGENTS §15/§16).
- CI do SHA: obtida via pull_request_read get_check_runs (o conector expõe check-runs) — 22 checks: 17 completed/success (incl. validate-agent-rules, Trivy gate, CodeQL, Semgrep, RLS, Visual Regression), 2 skipped, 3 in_progress no momento da última leitura (Central Birth Hub 360 / application gate, SonarQube, Schemathesis), 0 falhas. Os 3 em andamento não foram aguardados até o fim; nenhum deles é específico deste diff de 2 linhas, e Schemathesis/Sonar já eram vermelhos na main em rodadas anteriores (registro em memória), mas isso NÃO foi reverificado nesta auditoria.
- Clone público: 1ª tentativa em /tmp falhou por falta de espaço (tmpfs de 512M); clone shallow da branch no workspace concluiu com HEAD exato b7af2e9f, mas o conteúdo falhou no check de risco de execução do sistema, que proibiu executar/instalar/testar o conteúdo do repo. Clone removido sem executar nada dele.
- NÃO EXECUTADO: prisma generate, tsc --noEmit, lint, format:check, test:architecture e vitest do escopo — motivo: bloqueio de risco de execução do sistema sobre o conteúdo clonado (mesmo bloqueio das rodadas anteriores). As alegações do autor (373 testes, tsc 0, lint 0 erros, format limpo, controle negativo) NÃO foram reproduzidas pelo auditor; são consistentes com o diff por leitura, mas seguem como alegação do autor.
- Base de evidência do veredito: leitura integral do diff e dos arquivos de contexto via API no SHA exato + CI do SHA (parcial, 0 falhas nos 19 checks concluídos). Gates locais NÃO reproduzidos.

## Achados e Pendências
### OBRIGATÓRIO
- Nenhum.

### OPCIONAL
- **O-1** Propriedade: `src/features/prospecting/**` pertence ao Agente 43 (MATRIZ_PROPRIEDADE.md:67); a alteração veio pela frente 97 sem exceção/handoff registrado no commit ou no PR (AGENTS.md §15/§16). Registrar a exceção (o 97 é o dono de RBAC/B-02, AGENTS.md:207) ou o handoff ao 43. Não bloqueia este PR.
- **O-2** Corpo do PR cita `lib/auth/authorization.ts` como fonte do requireRole; o middleware importado é `src/shared/middlewares/requireRole.ts`, que delega a hierarquia àquele arquivo. Imprecisão documental, sem efeito no código.
- **O-3** Corpo do PR afirma que todas as rotas sem requireRole estão "documentadas como intencionais no código"; GET /providers (prospecting.routes.ts:132) não tem esse comentário e GET /searches/:searchId só documenta tenancy. Corrigir a afirmação ou documentar no código.

### DECISÃO HUMANA
- **D-1** GET /api/prospecting/providers (prospecting.routes.ts:132) segue acessível a qualquer papel autenticado do tenant, inclusive VISUALIZADOR, e devolve o mesmo getTurboProviderHealth() do POST /providers/test restrito a ADMIN/GESTOR — incluindo o estado de autenticação da Apollo (turboHealth.service.ts:5-6, sem chave exposta). Se o piso administrativo vale para o diagnóstico, esta rota o contorna pela leitura; se é intencional (badge de status na UI), registrar no código. Fora do escopo da DEM-20261211-004; não bloqueia este PR, mas a intencionalidade alegada não está documentada.
- **D-2** POST/DELETE /saved-searches (prospecting.routes.ts:500-553) permitem escrita/exclusão por VISUALIZADOR (papel somente-leitura), ainda que escopadas por organizationId e sem custo por chamada (documentado em 554-556). Decidir se o papel somente-leitura pode gravar/apagar buscas salvas do tenant.

### Pendências fora do escopo
- **P-1** outbound: POST /prospect (src/features/prospecting/outbound/server/routes/prospect.routes.ts:49-53) sem checagem de papel (requireAuth não checa role, outbound/server/auth.ts:198-200), rota faturável que grava leads no sistema legado admin/user. Lacuna semelhante à corrigida aqui, pré-existente e declarada como não verificada pelo autor; abrir demanda própria (considerar que a remoção do outbound é frente separada, PR #709).
- **P-2** CI do SHA ainda tinha 3 checks em andamento na última leitura (application gate, SonarQube, Schemathesis); confirmar o desfecho antes do merge.

## Decisão
**APROVADO** (commit b7af2e9f2054b90464a0ad442cd75c5b1f28e438).
- A guarda está correta e mínima: requireRole(['ADMIN','GESTOR']) antes do handler, após authenticateToken/requireTenant no mount, mesmo piso de /providers/test, sem RBAC novo; o teste prova 403 sem chamar checkApolloConnection e 200 para ADMIN/GESTOR.
- Nenhum achado obrigatório; ressalvas são documentais/de propriedade (O-1 a O-3) e decisões de escopo vizinho (D-1, D-2, P-1) que não invalidam esta correção.
- Gates locais não reproduzidos por bloqueio de risco de execução; veredito por leitura no SHA exato + CI do SHA sem falhas nos checks concluídos.
- Qualquer alteração depois deste SHA invalida o parecer.
- Este parecer não autoriza merge: é decisão do Marcelo (ordem expressa).
