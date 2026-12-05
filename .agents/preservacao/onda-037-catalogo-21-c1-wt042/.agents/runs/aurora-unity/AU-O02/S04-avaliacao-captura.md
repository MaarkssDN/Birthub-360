# AU-O02-S04 — Avaliação de captura visual (T03)

Data: 2026-12-04 · Agente 05 — Luma · Modo: **LEITURA**
Complementa `S04-inventario-baseline-visual.md` §3. Este documento responde
especificamente à tarefa T03: viabilidade de captura Light/Dark/breakpoints
com dados sintéticos, e o bloqueio preciso caso não executada.

## Resultado: **BLOQUEADO / NÃO EXECUTADO**

### Estado do ambiente (verificado nesta sessão, fatos)

| Recurso | Estado | Evidência |
|---|---|---|
| Vite/Express do Birthub-360 | **NÃO está rodando** | `netstat`: portas 3000/4000/6379 em LISTENING; `curl localhost:3000/` retorna `<title>ConductorX — Orquestrando o Futuro da IA</title>` (Vite de **outro projeto**); `/api/health` → `{"service":"cx-aoc"}`. Portas 3024 (visual-audit), 5173, 4799 livres. |
| Docker infra | Saudável | `docker ps`: `birthhub_postgres` (5434→5432), `birthhub_redis` (6379), `birthhub_meilisearch` (7700), `birthhub_minio` (9000-9001), `birthhub_litellm` (4000), `birthhub_ollama` (11434) — todos Up. |
| `.env.test` | Presente | `ls .env.test` OK (não inspecionado — modo leitura). |
| Chromium/Playwright | NÃO VERIFICADO | `node_modules` não auditado; nenhuma execução de teste permitida neste modo. |
| Banco de teste `*_test` | NÃO VERIFICADO | Trava `assertE2eTestDatabase`/`assertTestDatabaseSafety` exige sufixo `_test`; não foi possível confirmar o database alvo sem subir nada. |

### Por que a captura não foi executada (bloqueio preciso)

1. **Nenhum servidor do app Birthub-360 no ar.** O harness visual
   (`playwright.visual.config.ts`, `npm run test:visual`) e o E2E
   (`playwright.config.ts`, `npm run test:e2e`) dependem de `webServer`
   efêmero que executa, na subida:
   - `prisma migrate deploy` (escreve no banco de teste);
   - `scripts/db/bootstrap-app-role.sh` (DDL de roles);
   - `npm run start:e2e` / `tests/e2e/e2e-server.ts` (servidor Express + stub
     Bitrix24 em 127.0.0.1:4799).
   Tudo isso **altera estado** (banco, roles, processos) → proibido no modo
   LEITURA desta missão.
2. **Alternativa "só frontend" não reproduz o harness**: `npm run dev`
   subiria Vite, mas as rotas `/app/*` exigem backend `/api` + sessão +
   banco; screenshots resultantes não seriam comparáveis aos baselines e
   ainda assim subiria um serviço (mudança de ambiente).
3. **Plataforma**: as baselines vigentes de `visual-regression/` são
   `*-linux.png` apenas. Mesmo com servidor no ar, uma captura local no
   Windows geraria arquivos `*-win32.png` **sem baseline de referência**
   (`updateSnapshots: 'none'` → falha por baseline ausente, não por diff).
   A suíte legada `tests/e2e/visual.spec.ts-snapshots/` tem win32, mas cobre
   só 3 cenários e usa `playwright.config.ts` (porta 3000 — **colide com o
   app estranho ConductorX** atualmente nessa porta).
4. **Colisão de porta confirmada**: porta 3000 ocupada por aplicação de
   terceiro. Qualquer execução futura deve fixar porta dedicada
   (`PORT`/`E2E_BASE_URL`/`BASE_URL=3024` do visual-audit) e validar que o
   servidor que responde é o Birthub (`/api/health` deve devolver serviço
   do app, não `cx-aoc`).

### O que falta para destravar (checklist para o orquestrador)

- [ ] Autorização expressa para modo que permita subir webServer E2E
      (com migrations no banco `_test`) **ou** agendamento do job CI
      `visual-baselines`/`test:visual` (Linux) — caminho oficial de
      re-golden já existente.
- [ ] Porta dedicada livre e verificação de que o servidor sob teste é o
      Birthub-360 (não o app estranho da porta 3000).
- [ ] Confirmação de que `.env.test` aponta para database `*_test` e que o
      Postgres de teste está acessível.
- [ ] Para comparação local no Windows: gerar baselines win32 uma única
      vez via `test:visual:update` autorizado, ou restringir a verificação
      visual a Linux/CI.

### Risco correlato encontrado (fato, evidência em arquivo)

`test-results/` (89 arquivos, todos de **2026-11-22**, anteriores a 01/dez)
contém 88 `error-context.md` de uma execução **falha** de
`visual-regression/visual.spec.ts`. O page snapshot de
`visual-Visual-Regression-T-8ffb7-...-desktop/error-context.md` mostra a
tela "Mesa Multi-IA" ("Nova Conversa", "Sessões Salvas", "Exportar HTML")
enquanto o teste aguardava o botão "Criar conta" da tela de signup do
Birthub — ou seja, **o run de 2026-11-22 foi contaminado pelo app estranho
na porta 3000** (mesmo risco que persiste hoje). `.last-run.json`:
`"status": "failed"`. Isso corrobora a recomendação de porta dedicada.
