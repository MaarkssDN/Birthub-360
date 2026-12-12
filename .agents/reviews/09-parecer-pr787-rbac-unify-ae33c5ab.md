Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 97 — `requireRole` como único middleware de papel e envelope 401/403 único (DEM-20261211-009 b) — PR #787 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/97-rbac-unify → main
Hash/Commit Auditado: ae33c5ab9d0eaea7664a0568bea3f9110509cd0a (merge-base 7f34e45d4 = main atual; 4 arquivos, +228/−23). Head conferido por `git ls-remote refs/pull/787/head` no fim da auditoria: o mesmo.
Parecer: APROVADO (condição: gate vermelho só por cota do Groq)

## Arquivos auditados (sha256, 16 primeiros hex)
- `src/features/feature-flags/routes/featureFlags.routes.ts` — 9e6fbc3849c98f0d
- `src/shared/middlewares/__tests__/requireRole.unit.test.ts` — f7f4a4b09701f4b9
- `src/shared/middlewares/requireRole.ts` — 87a0960523d708f1
- `tests/unit/security/rbac-single-middleware.test.ts` — fcb2eaed0a4437a8

## Verificações de Gate
- [x] Escopo: `requireRole.ts`, a única rota que usava o enforcer (`featureFlags.routes.ts`, PUT/DELETE `/:key` → `requireRole(['ADMIN'])`, mesmo piso de `enforceAdminOnly`) e testes. `enforcer.ts` continua exportado e intocado.
- [x] Mérito: `assertUnambiguousRoleList` (`requireRole.ts:98`, roda ao montar a rota) recusa lista vazia, papel fora de `ROLE_HIERARCHY` e lista que não seja "do piso para cima". Conferi todas as chamadas de `src/shared/middlewares/requireRole` em `src/`: só aparecem `['ADMIN']`, `['GESTOR']`, `['VISUALIZADOR']`, `['ADMIN','GESTOR']`, `['ADMIN','GESTOR','CLOSER','SDR']` e as constantes `COMMERCIAL_INTELLIGENCE_ROLES`/`COPILOTO_IA_*`/`ADMIN_OR_GESTOR_ROLES`, todas válidas. As listas `['admin']` (25×) estão em `src/lib/voice-hub/routes/*` e usam o `requireRole` próprio do voice-hub (`src/lib/voice-hub/middlewares/rbac.ts:51`), que este PR não toca: o boot não quebra.
- [x] Checagem de tenant nova (`requireRole.ts:111`): `authenticateToken` já recusa usuário sem `organizationId`, então nas rotas montadas no padrão nada muda; é defesa em profundidade.
- [x] Envelope: 401/403 ganham `code`, `requiredRoles`, `userRole`; `success` e o texto de `error` são os mesmos de antes (mudança só aditiva). O teste de integração de feature flags verifica só status 403.
- [x] Checagens locais: `npx tsc --noEmit` exit 0; `biome lint`/`format` nos 4 arquivos: exit 0; vitest unit (`requireRole.unit.test.ts`, `rbac-single-middleware.test.ts`, `src/lib/auth`): 6 arquivos, 43/43.

## CI do SHA (check-runs)
- Verdes: `build`/SonarCloud/SonarQube, Trivy (3), CodeQL (3), Semgrep, secret scan, dependency review (2), `validate-agent-rules`, RLS, SBOM, Schemathesis, Visual Regression e Gate, bundle budget.
- `application gate`: execução anterior (job 150443091150) **falhou só no passo Verify AI com Groq HTTP 429** (cota externa; conferido no log). Uma reexecução (job 150479026657) estava em andamento no fim desta auditoria.

## Achados e Pendências
Nenhum achado OBRIGATÓRIO.

### OPCIONAL
- **O-1** O título diz "único middleware de papel", mas o voice-hub segue com `requireRole` próprio e papéis minúsculos (`'admin'`). O teste-guarda `rbac-single-middleware.test.ts` só barra imports de `lib/auth/rbac/enforcer`; não pega um terceiro middleware nem o do voice-hub. Registrar como escopo restante da DEM-009.
- **O-2** `enforcer.ts` fica exportado sem uso em rotas; remover depende do handoff 97→96 citado no PR.

### DECISÃO HUMANA
- Nenhuma além do merge.

## Decisão
**APROVADO** (commit ae33c5ab9d0eaea7664a0568bea3f9110509cd0a), com a condição de que o `application gate` deste SHA termine verde ou falhe apenas em Verify AI por Groq 429. Se a reexecução mostrar outra falha, este parecer não vale.

- Integração/e2e com Postgres não rodados localmente (CI). Qualquer alteração depois deste SHA invalida a aprovação. Não autoriza merge (exige ordem expressa do Marcelo).
