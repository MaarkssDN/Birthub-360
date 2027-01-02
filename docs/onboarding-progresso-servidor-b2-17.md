# Progresso de onboarding no servidor — B2-17 (Suri 37)

Desenho + fatia sintética. **Desligada por padrão, sem ativar para cliente.**
Ativação/divulgação é decisão de Marcelo.

## Problema

O progresso de onboarding (tour visto, passos do checklist, dispensa) vive
só em `localStorage` por navegador (`src/features/onboarding/tourStorage.ts`,
`src/features/onboarding/ui/Checklist.tsx`,
`src/components/onboarding/FirstStepsChecklist.tsx`). Trocar de dispositivo
ou de navegador perde o estado e o usuário revê tour/checklist. A UI já
declara que o estado é local; esta fatia cria a persistência no servidor
para sincronizar quando for ativada.

## Contrato

- `GET /api/onboarding/progress` → estado do usuário autenticado na
  organização da sessão. Sem linha gravada, devolve o estado vazio.
- `PUT /api/onboarding/progress` → grava o estado completo:
  `{ tourSeen: boolean, completedStepIds: string[] (máx. 100, ids de até 80
  caracteres, deduplicados), checklistDismissed: boolean }`.
- Resposta: `{ success: true, data: { version: 1, tourSeen,
  completedStepIds, checklistDismissed, updatedAt } }`.
- `organizationId` e `userId` vêm **sempre da sessão**
  (`authenticateToken` + `requireTenant` no mount em
  `src/bootstrap/routes.ts`); valores no corpo são ignorados. Um usuário não
  lê nem grava o progresso de outro, nem o de outra organização.
- Contrato também em `docs/openapi.yaml` (`/onboarding/progress`).

## Desligada por padrão

Flag `ONBOARDING_SERVER_PROGRESS_ENABLED` no catálogo
(`FEATURE_FLAG_REGISTRY`) com `enabledByDefault: false`. Com a flag
desligada para a organização, GET e PUT respondem **404** e nada é lido nem
gravado. Ligar é override por organização via `/api/feature-flags` (ADMIN),
após decisão de Marcelo. A UI atual não chama a rota — comportamento do
cliente não muda nesta fatia.

## Persistência — sem migração

Reusa a tabela `Setting` existente, cuja chave única é
`(organizationId, userId, key)`, com a chave `onboarding.progress.v1` —
mesmo padrão de `SettingOrganizationModulesRepository`, escopado por
usuário. **Nenhuma alteração de schema/migração nesta fatia** (propriedade
Pietro 11 / Vera 12). Se o progresso um dia precisar de consulta ou
agregação própria (ex.: relatório de ativação por coorte), a migração para
tabela dedicada é handoff para Pietro/Vera, com backfill a partir das linhas
`Setting` desta chave.

## Ativação futura (fora desta fatia)

1. Decisão de Marcelo de ativar (e para quais organizações).
2. Cliente sincroniza: ao logar, GET e funde com o `localStorage`
   (servidor vence em `tourSeen`/`checklistDismissed`; união de
   `completedStepIds`); ao mudar localmente, PUT com debounce.
3. Ligar a flag por organização e acompanhar erro/latência antes de abrir
   para todas.

## Evidência desta fatia

Testes unitários do serviço (flag desligada → 404 sem gravar; estado vazio;
gravar/relê; isolamento por usuário e por organização; corpo com
`organizationId`/`userId` alheios ignorado; corpo inválido → 400 sem gravar)
em `src/features/onboarding/server/__tests__/onboardingProgress.service.test.ts`.
Typecheck/build/suíte completa e prova contra banco real ficam para o CI no
head exato.
