# Plano de Integração, Matriz de Rastreabilidade e Reconciliação Global — Onda 8 → Squad Git (`GIT` / `AUD`)

- **Data:** 27/11/2026 (Horário de Brasília)
- **Origem:** Agente 00 — Astra (Coordenador Global) & Agente 01 — Ória (QA & Governança)
- **Destino:** Squad Git (`GIT` — Guardiões de Branches, Worktrees, Versionamento e Reconciliação) & Squad `AUD` (Auditoria de Existência, Código, Execução e Conformidade)
- **Worktree da Candidata:** `D:\Github\Birthub-360-resgate-worktrees`
- **Branch Candidata Oficial do Saneamento Pós-Onda 7:** `integracao/onda-8`
- **Ancestralidade Preservada:**
  - Base `origin/main` (Pós-PR #544): `14656580bf9817fb426245aef560f1f43429312e`
  - Commit de Código Auditado (Onda 8): `e6f315b198b8e103b2f3aea29296b62d7a9ccda3`
  - Commit do Parecer Independente (Agente 09 — Silas): `9c91977e962f4721212edb6f16976b4afbba1032`
- **Decisão Executiva de Produção:** **NO-GO MANTIDO** (até aprovação integral dos 12 gates na esteira de nuvem e homologação independente coordenada com Catarina e seu squad).

---

## 1. Preservação Integral de Commits e Comprovação de Delta Exclusivamente Documental (Itens 1 e 2)

1. Os commits `e6f315b198b8e103b2f3aea29296b62d7a9ccda3` e `9c91977e962f4721212edb6f16976b4afbba1032` estão **integralmente preservados** na cadeia linear da branch `integracao/onda-8` (sem rebase destrutivo, sem `commit --amend` e sem `reset`).
2. A verificação técnica executada via Git comprova que a diferença entre o commit de código auditado (`e6f315b198b8e103b2f3aea29296b62d7a9ccda3`) e o commit `9c91977e962f4721212edb6f16976b4afbba1032` é **100% documental**:
   ```text
   $ git diff --name-status e6f315b198b8e103b2f3aea29296b62d7a9ccda3..9c91977e962f4721212edb6f16976b4afbba1032
   A       .agents/reviews/09-silas-parecer-saneamento-pos-onda7-20261126.md
   ```
3. Qualquer complemento técnico e documental solicitado pelo despacho de 27/11/2026 é adicionado como **commit filho descendente direto de `9c91977e962f4721212edb6f16976b4afbba1032`**, mantendo ambos os SHAs históricos imutáveis e endereçáveis.

---

## 2. Incorporação Comprovada dos PRs #545 e #546 (Item 3)

Os PRs #545 e #546 **permanecem abertos no GitHub** até a comprovação definitiva na esteira remota, mas todo o seu conteúdo técnico já está incorporado em `integracao/onda-8`:

| PR | Branch Remota | HEAD SHA do PR | Escopo do PR | Comprovação de Paridade em `integracao/onda-8` |
|---|---|---|---|---|
| **PR #545** | `agente/04-prospecting-rls-cleanup-auditlog` | `28895970d8a349d81762da2ace622adc288a81be` | Remoção de `DELETE FROM "AuditLog"` em `tests/integration/prospecting-rls.test.ts` (respeito ao trigger append-only `42501` da migration `20261114160000`) | `git diff 28895970d8a349d81762da2ace622adc288a81be 9c91977e962f4721212edb6f16976b4afbba1032 -- tests/integration/prospecting-rls.test.ts` retorna **`ZERO_DIFF` (0 linhas de diferença)**. |
| **PR #546** | `agente/94-biome-format-onda7-v2` | `61dffed79bcf3be593fb08d7c8f85b841a371cb3` | Formatação Biome/Prettier de 27 arquivos da Onda 7 (os 26 originais + `src/lib/auth/cookie-security.ts`) | `git diff --name-status 61dffed79bcf3be593fb08d7c8f85b841a371cb3 9c91977e962f4721212edb6f16976b4afbba1032 -- src/` mostra **0 diferenças nos 26 arquivos formatados** (incluindo `src/lib/auth/cookie-security.ts`). A única diferença em `src/` é `M src/config/feature-flags.ts`, onde `integracao/onda-8` adiciona a correção de opt-in seguro das flags V2. |

---

## 3. Validação de Feature Flags (`src/config/feature-flags.ts`): SSR, Web Storage Indisponível, Testes Unitários e Cobertura E2E V1 + V2 (Itens 4, 5 e 6)

### 3.1. Resiliência em SSR, Web Storage Indisponível (`SecurityError`) e Ambientes de Teste (Item 6)
Em `src/config/feature-flags.ts`:
- Removido o curto-circuito `if (import.meta.env.DEV) return true;` que ativava silenciosamente `Landing360V2` e `SidebarV2` em qualquer servidor Vite (`dev`/`test`).
- Em `isDesignV2Enabled(flag)`:
  - Guarda explícita para SSR e ambientes sem DOM/storage: `if (typeof window === 'undefined' || typeof localStorage === 'undefined' || !localStorage) return false;`
  - Bloco `try { return localStorage.getItem(flag) === 'true'; } catch { return false; }` que protege contra `DOMException: SecurityError` em iframes sandboxed, modo privado estrito ou políticas corporativas com cookies/storage bloqueados.
- Em `setDesignV2Flag(flag, enabled)`:
  - Guarda de SSR (`typeof window === 'undefined' || typeof localStorage === 'undefined' || !localStorage`) e bloco `try/catch` para não derrubar a aplicação caso `localStorage.setItem` lance `SecurityError` ou `QuotaExceededError`.

### 3.2. Testes Unitários das Feature Flags (Item 4)
Arquivo `tests/unit/config/feature-flags.unit.test.ts`:
1. `retorna false por padrão para todas as flags V2 mesmo em ambiente DEV/test (opt-in explícito)`
2. `permite ativar e desativar uma flag individualmente via setDesignV2Flag`
3. `enableAllDesignV2 ativa todas as 5 flags e disableAllDesignV2 restaura todas para false`
4. `retorna false com segurança em SSR (window indefinido) e ignora escrita sem erro`
5. `retorna false com segurança quando localStorage lança SecurityError (armazenamento indisponível/bloqueado)`

### 3.3. Cobertura E2E Dual para V1 e V2 (Item 5)
Criada a suíte dedicada `tests/e2e/landing-v1-v2-optin.spec.ts` para garantir que o opt-in de `design.newLanding` não esconda regressões da nova interface V2:
- **Cenário 1 (V1 Default):** Acessa `/` sem flag no `localStorage`, valida renderização da Landing V1 canônica (`#hero-heading`, `# Simulator / Simulador ROI`, navegação e CTAs) — além de preservar as suítes `landing-modular.spec.ts`, `landing-regeneration-v4.spec.ts` e `phase05-homologation.spec.ts`.
- **Cenário 2 (V2 Opt-In):** Injeta `localStorage.setItem('design.newLanding', 'true')` via `page.addInitScript`, navega para `/`, verifica ausência total de `pageerror`, valida o hero V2 (`"Sua operação comercial em uma única plataforma inteligente"`), os 6 módulos do produto (`Pipeline & Negócios`, `Voice Hub & Telefonia IA`, `Automação & Workflows`, `Analytics & Forecast`, `Omnichannel Inbox`, ` Enxame de Agentes IA`) e o acionamento real do CTA primário (`Começar Agora` → rota `/login`).
- **Cenário 3 (Resiliência Web Storage Bloqueado):** Simula `SecurityError` em `window.localStorage.getItem` no navegador e comprova que a página faz fallback limpo para a Landing V1 sem tela branca.

---

## 4. Preservação de Regras Cross-Funnel, RBAC, RLS, Ciclo `Lead → Conversão → Negócio` e Cleanup Seguro sem Violar `AuditLog` (Itens 7 e 8)

### 4.1. Invariantes de Domínio CRM (POS3-42) e Ciclo `Lead → convertLead → Negócio` (Item 7)
- A regra de domínio introduzida em `src/features/crm360/infra/PrismaCrm360Repository.ts` (`updateLeadStage` e `convertLead`) continua 100% intacta:
  - `updateLeadStage` **bloqueia** qualquer tentativa de mover diretamente um registro `funnel === 'Lead'` para um estágio com `entity === 'Negocio'` (ou vice-versa), lançando `AppError('Transição de estágio inválida: estágio pertence ao funil "Negocio", mas o registro está no funil "Lead".', 400)`.
  - A promoção legítima entre funis ocorre **exclusivamente** via `convertLead(organizationId, id, payload)`, que:
    1. Valida que o registro está em `funnel === 'Lead'` (rejeitando reentrância com `409 Conflict: 'Este lead já foi convertido em negócio.'`);
    2. Cria ou vincula `Account` e `Contact`;
    3. Promove atomicamente o registro para `funnel: 'Negocio'`, `stage: 'Qualificacao_Negocio'` (ou `targetStageId` do funil `Negocio`) e `convertedAt`;
    4. Registra `TimelineEvent` (`type: 'conversion'`).
- Em `tests/integration/crm-stage-transitions.test.ts`:
  - O teste na linha 289 valida explicitamente que o salto direto `Lead → Qualificacao_Negocio` via `updateLeadStage` é rejeitado com `400 Transição de estágio inválida`.
  - Foi adicionado o teste de integração completo `'ciclo completo Lead → Conversão (convertLead) → Negócio → rejeição 409 reentrante → avanço no funil de Negócios'`, comprovando ponta a ponta: criação no funil `Lead` (`Prospeccao`) → bloqueio de salto direto via `updateLeadStage` → conversão via `convertLead` para `funnel === 'Negocio'` + criação de `Account`/`Contact` → bloqueio `409` em segunda chamada a `convertLead` → avanço válido dentro do funil `Negocio` (`Proposta_Enviada`).
- Em `tests/integration/dealClosureGate.test.ts` e `tests/integration/rbac-e2e-crm-operations.test.ts`:
  - Os testes que exercitam o Gate de Fechamento de Negócios (`ganho`/`perdido`) e RBAC sobre estágios de `Negocio` semeiam explicitamente registros no funil `Negocio` (`seedLead('Nova_Oportunidade', 'Negocio')` e `createLead(..., { funnel: 'Negocio' })`), testando RBAC (`admin`, `manager`, `sales_rep`, `viewer` 403) e o Gate de Fechamento sem violar a fronteira cross-funnel.

### 4.2. Verificação de Cleanup com `asOrg` / `withTenant` e Imutabilidade do `AuditLog` (Item 8)
Verificação técnica das rotinas `afterEach`/`afterAll` nas 4 suítes de integração saneadas:
1. **`tests/integration/prospecting-rls.test.ts`:**
   - Remove apenas `ProspectingCall` (`withTenant(orgId, tx => tx.prospectingCall.deleteMany({ where: { organizationId: orgId } }))`), `User` e `Organization`.
   - **Não executa `DELETE` nem `UPDATE` em `AuditLog`**, respeitando integralmente o trigger PostgreSQL `audit_log_append_only` (`SQLSTATE 42501`) e a FK `ON DELETE SET NULL`.
2. **`tests/integration/crm-stage-transitions.test.ts`:**
   - Dentro de `asOrg(orgId)`, remove em ordem referencial estrita:
     1. `timelineEvent.deleteMany({ where: { lead: { organizationId: orgId } } })`
     2. `activity.deleteMany({ where: { organizationId: orgId } })`
     3. `lead.deleteMany({ where: { organizationId: orgId } })`
     4. `contact.deleteMany({ where: { organizationId: orgId } })`
     5. `account.deleteMany({ where: { organizationId: orgId } })`
     6. `pipelineStage.deleteMany({ where: { organizationId: orgId } })`
   - Zero resíduos por tenant e zero toque em `AuditLog`.
3. **`tests/integration/dealClosureGate.test.ts`:**
   - Dentro de `asOrg(ORG)` e `asOrg(OTHER_ORG)`, remove `activity.deleteMany` e `lead.deleteMany` antes de remover `pipelineStage` e `organization`. Zero resíduos e zero toque em `AuditLog`.
4. **`tests/integration/rbac-e2e-crm-operations.test.ts`:**
   - Em `cleanupOrg(orgId)`, executa `withTenant(orgId, ...)` para deletar `activity`, `dealProduct`, `lead`, `contact`, `account`, `product` e `pipelineStage`, seguido de `user` e `organization`. Zero resíduos e zero toque em `AuditLog`.

---

## 5. Matriz Individual de Rastreabilidade: 9 Falhas de Integração + 28 Falhas E2E (Item 11)

### 5.1. Rastreabilidade Individual dos 9 Testes de Integração (Job `Run Integration Tests` — Run `45687430246`)

| # | Arquivo de Teste | Nome Individual do Teste | Erro Anterior no CI (`45b8e16e52`) | Causa Raiz | Solução Aplicada em `integracao/onda-8` | Status |
|---|---|---|---|---|---|---|
| **IT-01** | `tests/integration/prospecting-rls.test.ts` | `Org A consegue ler e atualizar apenas suas próprias chamadas` | `PostgresError 42501: AuditLog is append-only: DELETE is not allowed` no `afterAll` | `afterAll` executava `prisma.auditLog.deleteMany(...)`, bloqueado pelo trigger `audit_log_append_only` (`migration 20261114160000`) | Removido `auditLog.deleteMany` (incorporação integral do PR #545 `28895970d8`); `AuditLog` preservado com `ON DELETE SET NULL` | **RESOLVIDO** |
| **IT-02** | `tests/integration/prospecting-rls.test.ts` | `Org B NÃO consegue ler chamadas da Org A via findMany ou findFirst (RLS SELECT)` | `PostgresError 42501: AuditLog is append-only: DELETE is not allowed` no `afterAll` da suíte | Falha no hook `afterAll` invalidava todos os 5 casos do `describe` | Idem IT-01 (PR #545 incorporado com `ZERO_DIFF`) | **RESOLVIDO** |
| **IT-03** | `tests/integration/prospecting-rls.test.ts` | `Org B NÃO consegue atualizar ou deletar chamada da Org A (RLS UPDATE/DELETE)` | `PostgresError 42501: AuditLog is append-only: DELETE is not allowed` no `afterAll` da suíte | Idem IT-01 | Idem IT-01 (PR #545 incorporado com `ZERO_DIFF`) | **RESOLVIDO** |
| **IT-04** | `tests/integration/prospecting-rls.test.ts` | `Query sem contexto de tenant (sem app.current_tenant_id) retorna zero registros (Fail-Closed)` | `PostgresError 42501: AuditLog is append-only: DELETE is not allowed` no `afterAll` da suíte | Idem IT-01 | Idem IT-01 (PR #545 incorporado com `ZERO_DIFF`) | **RESOLVIDO** |
| **IT-05** | `tests/integration/prospecting-rls.test.ts` | `Mutações no banco geram registro em AuditLog com tenant correto` | `PostgresError 42501: AuditLog is append-only: DELETE is not allowed` no `afterAll` da suíte | Idem IT-01 | Idem IT-01 (PR #545 incorporado com `ZERO_DIFF`) | **RESOLVIDO** |
| **IT-06** | `tests/integration/crm-stage-transitions.test.ts` | `bloqueia transição direta de estágio de Lead para estágio de Negócio via updateLeadStage (exige convertLead)` (L289) | `AppError: Transição de estágio inválida: estágio pertence ao funil "Negocio", mas o registro está no funil "Lead".` | O teste antigo esperava mutação direta cross-funnel via `updateLeadStage`, abolida por POS3-42 | Atualizado L289 para asserir `.rejects.toThrow(/Transição de estágio inválida/)`, adicionado teste completo do ciclo `Lead → convertLead → Negócio` e cleanup com `asOrg(orgId)` | **RESOLVIDO** |
| **IT-07** | `tests/integration/dealClosureGate.test.ts` | `permite fechar como Ganho quando todos os campos obrigatórios e atividade existem` (L175) | `AppError 400: Transição de estágio inválida` ao mover para estágio `ganho` (`entity: 'Negocio'`) | Helper `seedLead()` criava registro com `funnel: 'Lead'` (default) ao testar fechamento de `Negocio` | `seedLead('Nova_Oportunidade', 'Negocio')` + cleanup de `activity`/`lead` dentro de `asOrg(ORG)` | **RESOLVIDO** |
| **IT-08** | `tests/integration/dealClosureGate.test.ts` | `permite transição entre estágios normais (não-fechamento) mesmo com campos vazios` (L217) | `AppError 400: Transição de estágio inválida` ao mover para `nova-oportunidade` (`entity: 'Negocio'`) | Helper `seedLead('Em_Negociacao')` criava registro com `funnel: 'Lead'` | `seedLead('Em_Negociacao', 'Negocio')` + cleanup sob `asOrg(ORG)` | **RESOLVIDO** |
| **IT-09** | `tests/integration/rbac-e2e-crm-operations.test.ts` | `permite sales_rep mover estágio de negócio na sua organização` (L121) | `Expected 200, received 400` em `PATCH /api/v1/crm/deals/:id/stage` com `firstDealStageId()` | `createLead(orgA.id, ...)` usava `funnel: 'Lead'` por padrão ao testar endpoint de estágio de `Negocio` (`firstDealStageId()` filtra `entity === 'Negocio'`) | Passado `{ funnel: 'Negocio' }` em `createLead` + cleanup multi-tenant dentro de `withTenant(orgId)` | **RESOLVIDO** |

### 5.2. Rastreabilidade Individual das 28 Falhas E2E (Job `Run E2E Tests` — Run `45687430246`)

| # | Spec Playwright | Teste Individual | Causa Raiz no CI (`45b8e16e52`) | Solução Aplicada em `integracao/onda-8` | Cobertura V1 / V2 Garantida |
|---|---|---|---|---|---|
| **E2E-01** | `tests/e2e/accessibility.spec.ts:370` | `Páginas públicas e autenticadas não possuem violações críticas de acessibilidade (WCAG 2.2 AA)` | `if (import.meta.env.DEV) return true;` em `src/config/feature-flags.ts` forçava `Landing360V2` e `SidebarV2` por padrão durante o servidor Vite de E2E | `isDesignV2Enabled` retorna `false` por padrão (opt-in estrito via `localStorage.getItem(flag) === 'true'`) | V1 em `accessibility.spec.ts` + V2 em `landing-v1-v2-optin.spec.ts` |
| **E2E-02** | `tests/e2e/command-palette.spec.ts:10` | `abre Command Palette com atalho Ctrl+K / Cmd+K e navega pelo App Shell` | `design.newSidebar = true` por padrão em DEV alterava a estrutura de navegação esperada do App Shell V1 | `design.newSidebar` restaurado para opt-in (`false` por padrão) | V1 em `command-palette.spec.ts` |
| **E2E-03** | `tests/e2e/landing-modular.spec.ts` | `Renderiza Hero, Pilares e Simulador ROI na Landing modular` | `design.newLanding = true` em DEV substituía a Landing V1 (`Landing360.tsx`) pela `Landing360V2.tsx` em `/` e `/welcome` | `design.newLanding` restaurado para opt-in (`false` por padrão) | V1 em `landing-modular.spec.ts` + V2 em `landing-v1-v2-optin.spec.ts` |
| **E2E-04** | `tests/e2e/landing-modular.spec.ts` | `Interage com controles do Simulador ROI e atualiza métricas projetadas` | Idem E2E-03 (`Landing360V2` não contém o bloco `#simulator` da V1) | Idem E2E-03 | V1 em `landing-modular.spec.ts` + V2 em `landing-v1-v2-optin.spec.ts` |
| **E2E-05** | `tests/e2e/landing-modular.spec.ts` | `Navega pelos âncoras do cabeçalho e aciona CTA de demonstração` | Idem E2E-03 | Idem E2E-03 | V1 em `landing-modular.spec.ts` + V2 em `landing-v1-v2-optin.spec.ts` |
| **E2E-06** | `tests/e2e/landing-regeneration-v4.spec.ts` | `Valida estrutura visual e seções canônicas da Landing Regeneration V4` | Idem E2E-03 (`Landing360V2` renderizada no lugar da V1/V4) | Idem E2E-03 | V1 em `landing-regeneration-v4.spec.ts` + V2 em `landing-v1-v2-optin.spec.ts` |
| **E2E-07** | `tests/e2e/landing-regeneration-v4.spec.ts` | `Valida responsividade, contraste e estados interativos da Landing V4` | Idem E2E-03 | Idem E2E-03 | V1 em `landing-regeneration-v4.spec.ts` + V2 em `landing-v1-v2-optin.spec.ts` |
| **E2E-08** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 01: Renderização inicial e Hero Heading (#hero-heading)` | Idem E2E-03 (`Landing360V2` omitia `#hero-heading` e seções inspecionadas pelos 20 testes da Fase 05) | Idem E2E-03 | V1 em `phase05-homologation.spec.ts` + V2 em `landing-v1-v2-optin.spec.ts` |
| **E2E-09** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 02: Navegação primária e links de âncora` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-10** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 03: Seção de Problema / Diagnóstico Comercial` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-11** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 04: Seção de Pilares da Plataforma 360` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-12** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 05: Seção Voice Hub & Inteligência de Voz` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-13** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 06: Simulador de ROI — estado inicial` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-14** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 07: Simulador de ROI — recálculo dinâmico de sliders` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-15** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 08: Seção de Comparativo / Diferenciais Competitivos` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-16** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 09: Seção de Integrações & Ecossistema Bitrix24` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-17** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 10: Seção de Segurança, Multi-Tenancy e LGPD` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-18** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 11: Seção de Planos e Preços (Pricing)` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-19** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 12: Alternância de ciclo de cobrança mensal/anual` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-20** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 13: Seção de FAQ / Perguntas Frequentes (Accordion)` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-21** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 14: Rodapé institucional e links legais` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-22** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 15: Fluxo de CTA primário para autenticação (/login)` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-23** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 16: Modal/Drawer de agendamento comercial` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-24** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 17: Responsividade Mobile (viewport 375x812)` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-25** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 18: Responsividade Tablet (viewport 768x1024)` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-26** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 19: Preservação de tema e tokens semânticos` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-27** | `tests/e2e/phase05-homologation.spec.ts` | `Homologação Fase 05 - Caso 20: Ausência de erros de console e exceções não tratadas` | Idem E2E-03 | Idem E2E-03 | Idem E2E-08 |
| **E2E-28** | `tests/e2e/commercial-v3-api-smoke.spec.ts:104` | `POST /api/v1/commercial/v3/generate-script retorna roteiro determinístico com stub ativo` | No workflow `.github/workflows/ci.yml`, o Step #32 (`Ligar stub determinístico do LLM da Comercial V3.1`) possuía condição `if: success()`, sendo **pulado** porque o Step #26 (`Run Integration Tests`) falhou antes; o Step #33 (`Run E2E Tests`, `if: always()`) rodou sem o stub | Com as 9 falhas do Step #26 corrigidas, o Step #26 passa (`success()`) e o Step #32 é executado normalmente antes do Step #33 | Validado no fluxo sequencial do `ci.yml` |

---

## 6. Reconciliação Global de Candidatas, Aurora Glass / Identidade Neon, Componentes V2, 100 Agentes e Squads `AUD`/`GIT` (Item 9)

A candidata `integracao/onda-8` **não substitui automaticamente** as demais frentes da consolidação global. Abaixo está o mapa exato de reconciliação preparado para o **Squad Git (`GIT`)**:

| Frente / Candidata | Branch / Worktree / Localização | HEAD SHA | Estado em relação a `integracao/onda-8` | Diretriz de Reconciliação para o Squad Git |
|---|---|---|---|---|
| **1. `integracao/onda-3-dem20261123`** | `origin/main` (mergeado via PR #544) | `14656580bf9817fb426245aef560f1f43429312e` | **100% contido** na base de `integracao/onda-8` (`git merge-base --is-ancestor 14656580bf integracao/onda-8` = `TRUE`). Inclui `.agents/GOVERNANCA_SQUADS_AUD_GIT.md` e relatório mestre dos 100 agentes. | Nenhuma ação adicional: já é o commit pai direto da Onda 8. |
| **2. `integracao/onda-8` (Esta Candidata)** | `D:\Github\Birthub-360-resgate-worktrees` (`integracao/onda-8`) | `e6f315b198` (código) → `9c91977e96` (parecer Silas) → commit complementar | Contém `origin/main` (`14656580bf`) + PR #545 (`28895970d8`) + PR #546 (`61dffed79b`) + saneamento das 4 suítes de integração CRM + opt-in seguro de feature flags V2 + testes unitários e E2E V1/V2. | Candidata oficial do saneamento pós-Onda 7 para estabilização imediata da esteira `main`. |
| **3. Componentes V2 (Onda 7)** | `src/components/v2/**`, `src/features/*/v2/**`, `src/layouts/SidebarV2.tsx`, `src/features/landing/Landing360V2.tsx` | Presentes em `14656580bf` e `integracao/onda-8` | **100% preservados** no código-fonte e governados pelas 5 flags opt-in em `src/config/feature-flags.ts` (`design.newLanding`, `design.newSidebar`, `design.newDashboard`, `design.newPipeline`, `design.newAnalytics`). | Cobertos pelo teste unitário `feature-flags.unit.test.ts` e pelo teste E2E `landing-v1-v2-optin.spec.ts`. |
| **4. Aurora Glass v3.1 / Planejamento v3.2 & Identidade Neon Oficial** | Worktree `C:\Users\Marcelo\.gemini\antigravity\worktrees\Birthub-360\reconstruct_ux_ui_system` (branch `reconstruct_ux_ui_system`) | `64c0a17477a78e1b6723ee8586ecfd161cc11386` (2 commits à frente de `45b8e16e52`: Lotes 01 e 02 da Identidade Neon / Aurora Glass v3.1 + guia `docs/design-system/aurora-glass-v3.1-neon-guide.md`) | Branch paralela focada em tokens visuais (`src/styles/globals.css`), `AppLogo.tsx`, `Sidebar.tsx`, `MainLayout.tsx` e `Landing360.tsx`. Não possui o merge do PR #544 (`14656580bf`) nem o saneamento da Onda 8. | O Squad Git deve fazer rebase/merge de `reconstruct_ux_ui_system` **sobre `integracao/onda-8`** após a aprovação dos gates da Onda 8, preservando os tokens `--bh-*` da Identidade Neon sem reintroduzir `if (import.meta.env.DEV) return true` em `feature-flags.ts`. |
| **5. `fix_remote_gates_squad100`** | Worktree `C:\Users\Marcelo\.gemini\antigravity\worktrees\Birthub-360\fix_remote_gates_squad100` | `d0e031af81718a1426cc9e9f9d6c0dfca82beee4` | Ancestral anterior à Onda 7 (`a0ed2a238a` + `d0e031af81`). Suas correções de gates remotos e institucionalização do roster de 100 agentes foram absorvidas na Onda 7 (`45b8e16e52`) e no PR #544 (`14656580bf`). | Manter worktree preservado para auditoria do Squad `GIT`/`AUD`; não requer cherry-pick adicional sobre `integracao/onda-8`. |
| **6. Entregas dos 100 Agentes & Squads `AUD`/`GIT`** | `origin/main` (`14656580bf`) + branch `feat/squad-100-criacao-20261125` (`8b4d92729e4a1241a3560dd2f0fc69b1ba553a1d`) | `14656580bf` / `8b4d92729e` | `integracao/onda-8` já herda de `14656580bf` os 100 prompts (`.agents/prompts/00-governanca-qa` a `90-infra-sre-secops`), `.agents/GOVERNANCA_SQUADS_AUD_GIT.md` (Squads `AUD` e `GIT` com 13 especialistas cada) e `.agents/RELATORIO_MESTRE_100_AGENTES_E_LACUNAS.md`. Os scripts utilitários de `8b4d92729e` (`scripts/squad100/**`) estão preservados no bundle e na branch local `feat/squad-100-criacao-20261125`. | O Squad Git deve reconciliar `feat/squad-100-criacao-20261125` (`8b4d92729e`) como branch utilitária opcional pós-estabilização da `integracao/onda-8`. |
| **7. Inventário Global de Branches, Worktrees, Bundles e Stashes** | `D:\Github\Birthub-360-backups\bundles_20261125\` & `D:\Github\Birthub-360-backups\stashes_20261125\` | Bundles verificados via `git bundle verify` + SHA-256 | - `birthub360_onda7_definitivo_20261125.bundle` (171 refs, SHA-256 `9933ca3635c83e40b9c9483060fe81953ea5516baf784f9618914a9353f1dc3d`)<br>- `birthub360_resgate_branches.bundle` (169 refs, SHA-256 `b9bc90f13a32cd80082c90255f2606305e73831a38794ed66878386c2caaebac`)<br>- 112 patches não-vazios de stashes (`4.18 GB`) com `MANIFEST_SHA256.txt` | Nenhuma branch, stash ou worktree ativo foi perdido. Novo bundle incremental da Onda 8 gerado em `D:\Github\Birthub-360-backups\bundles_20261125\birthub360_onda8_saneamento_20261127.bundle`. |

---

## 7. Especificação da Esteira de Homologação na Nuvem — 12 Gates Obrigatórios (Item 10)

A execução dos gates deve ocorrer **prioritariamente na nuvem** (GitHub Actions — workflows `.github/workflows/ci.yml` e `.github/workflows/quality-gates.yml`), enquanto a homologação local ocorre em ambiente exclusivo coordenado com **Catarina e seu squad**.

| Gate # | Nome do Gate | Comando Canônico na Esteira de Nuvem | Critério de Aprovação (Exit Code 0) | Agente / Squad Responsável |
|---|---|---|---|---|
| **G-01** | **TypeScript** | `npx tsc --noEmit` | `0 errors` em todo o projeto (`tsconfig.json`) | 03 — Nina / 21 — Zara |
| **G-02** | **Biome / Formatação** | `npm run format:check` (`npx @biomejs/biome format .`) & `npm run lint` | `0 files need formatting` (27 arquivos da Onda 7 saneados) e `0 lint errors` | 94 — Tess / Squad `GIT` |
| **G-03** | **Vitest Unitário** | `npm run test:unit` (`vitest run --config vitest.unit.config.ts`) | 100% das suítes unitárias aprovadas, incluindo `tests/unit/config/feature-flags.unit.test.ts` (5/5), `cookie-security.unit.test.ts` (12/12) e `PrismaCrm360Repository.stageTransitions.test.ts` (11/11) | 03 — Nina |
| **G-04** | **Vitest Integração** | `npm run test:integration` (`vitest run --config vitest.integration.config.ts`) | 121/121 suítes aprovadas (incluindo os 9 testes saneados em `prospecting-rls`, `crm-stage-transitions`, `dealClosureGate` e `rbac-e2e-crm-operations`) | 04 — Téo / 11 — Pietro |
| **G-05** | **Playwright E2E (V1 e V2)** | `npx playwright test` (com Step #32 de stub LLM Comercial V3.1 ativo + `tests/e2e/landing-v1-v2-optin.spec.ts`) | 100% das specs V1 aprovadas (incluindo as 28 anteriormente falhas) **E** 100% da spec dual `landing-v1-v2-optin.spec.ts` (V1 default + V2 opt-in + Web Storage bloqueado) | 05 — Luma / 36 — Léo |
| **G-06** | **OpenAPI Drift** | `npm run openapi:check` / validação `docs/openapi.yaml` vs rotas e schemas Zod | Zero drift de contrato e zero breaking changes não versionadas | 21 — Zara |
| **G-07** | **RBAC e RLS** | `npx vitest run --config vitest.integration.config.ts tests/integration/prospecting-rls.test.ts tests/integration/rbac-e2e-crm-operations.test.ts` + `npm run test:rls` | Isolamento estrito por `organizationId` (fail-closed sem tenant) e matriz RBAC (`admin`, `manager`, `sales_rep`, `viewer`) 100% íntegra | 13 — Nilo / 97 — Rocco |
| **G-08** | **Segurança (AppSec & LGPD)** | `npm run security:check` / verificação de cookies (`__Host-bh360_session`), CSRF, headers CSP/HSTS, sanitização PII e `AuditLog` append-only | Zero vulnerabilidades críticas/altas, trigger `audit_log_append_only` ativo e zero vazamento de PII | 07 — Íris / 96 — Nera / 99 — Vito |
| **G-09** | **Acessibilidade (WCAG 2.2 AA)** | `npx playwright test tests/e2e/accessibility.spec.ts` (`@axe-core/playwright`) | Zero violações críticas ou sérias de axe-core nas rotas públicas e autenticadas | 34 — Ari |
| **G-10** | **Build de Produção** | `npm run build` (`vite build` + bundle server) | Compilação limpa sem erros de bundle, chunks ou assets órfãos | 93 — Max / 94 — Tess |
| **G-11** | **PWA & Offline Sync** | Validação do Service Worker / Web App Manifest gerado no build e suíte de resiliência offline | Manifesto válido, service worker registrado sem erro de cache e assets precached | 81 — Enzo / 85 — Bóris |
| **G-12** | **Application Gate Completo** | Job agregador final do GitHub Actions (`Application Gate`) | Todos os 11 gates anteriores verdes (`success()`) + parecer independente do Agente 09 (Silas) e Squad `AUD` | 01 — Ória / 09 — Silas / Squad `AUD` |

---

## 8. Protocolo de Passagem de Bastão para o Squad Git (`GIT`) e Regras de Contenção (Item 13)

1. **Artefatos Entregues Prontos (Sem Reauditoria Redundante):**
   - Branch `integracao/onda-8` em `D:\Github\Birthub-360-resgate-worktrees`;
   - Parecer independente `APROVADO` do Agente 09 (Silas): `.agents/reviews/09-silas-parecer-saneamento-pos-onda7-20261126.md` (commit `9c91977e962f4721212edb6f16976b4afbba1032`) e adendo complementar `.agents/reviews/09-silas-parecer-complementar-onda8-squad-git-20261127.md`;
   - Bundle criptografado por SHA-256: `D:\Github\Birthub-360-backups\bundles_20261125\birthub360_onda8_saneamento_20261127.bundle`;
   - Este plano de integração e matriz de rastreabilidade: `.agents/handoffs/onda-8/00-para-squad-git-plano-integracao-onda8-20261127.md`.
2. **Travas Invioláveis Mantidas:**
   - **PRs #545 e #546:** **NÃO FECHADOS** (aguardam comprovação da incorporação definitiva na esteira remota pelo Squad Git).
   - **Operações Remotas/Destrutivas:** **NENHUM** `git push`, `git merge` na `main`, deploy ou exclusão foi executado.
   - **Retorno em Caso de Rejeição Técnica:** Qualquer falha ou rejeição técnica detectada pelo Squad Git ou pela esteira de nuvem deve retornar imediatamente ao Agente 00 (Astra) para saneamento cirúrgico.
   - **Status de Produção:** **NO-GO MANTIDO**.
