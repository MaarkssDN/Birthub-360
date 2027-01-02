# Voice Hub — arquivamento da árvore órfã (Lena 65)

Aprovação: Marcelo, 2026-12-13 10:19 -03 (via Astra) — reaproveitamento
seletivo + arquivamento do legado. Base pré-remoção: `2616be2a`.

## Preservação (antes da remoção)

- Tag local `arquivo/voice-hub-orfaos-2026-12-13` → `2616be2a`
- Branch local `arquivo/voice-hub-orfaos-branch-2026-12-13` → `2616be2a`
- Manifesto SHA-256 dos 94 arquivos removidos:
  `VOICE-HUB-ARQUIVAMENTO-MANIFESTO-65.sha256`
- Restauração comprovada: `git archive` da tag extraiu
  `components/studio/Canvas.tsx` com SHA-256 idêntico ao original
  (`234dcb9b…`). Restaurar qualquer arquivo:
  `git checkout arquivo/voice-hub-orfaos-2026-12-13 -- <caminho>`
  (após publicar a tag/branch, a restauração vale para todos; localmente
  já vale neste clone).

## Preservados (40 arquivos no escopo Lena)

12 alcançáveis das rotas vivas + testes novos da pilha e, por
reaproveitamento seletivo aprovado: `lib/moduleNotReady`,
`components/LiveSupervisor`, `ui/Visualizer`,
`components/NotificationCenter`, widgets Overview
(`Overview`/`overviewMetrics`/`overviewSections`/`overviewWidgets` + testes),
`hooks/useVoiceConversation` e `components/D3Chart` (exclusivo, revisão
final). Fecho de imports dos preservados conferido por grafo — nenhum
preservado importava arquivo removido.

## Removidos (94 arquivos)

88 do escopo Lena (Dashboard restante, Studio + store do Studio, landing
antiga, Login/Register/Playground/Results, shell paralelo
Sidebar/CommandPalette/ErrorBoundary/ThemeContext duplicados, landing/**,
`useDeveloperSettings`, `lib/studio/types`) + 6 testes externos que só
testavam código arquivado. `smoke.test.tsx` e `dashboard-smoke.test.tsx`
foram reduzidos ao que restou (Privacy/Terms; Overview), não deletados.
Fora do escopo e intocados: `commands/`, `voip/`, `recording/`,
`transcription/`, `services/`, `infra/`, `index.ts`, `types.ts`.

## Verificações

- Importadores externos conferidos: rotas vivas (`App.tsx`, `AppLayout`)
  só importam superfícies preservadas; testes externos do arquivado
  removidos/reduzidos acima.
- Sem import pendente nos arquivos mantidos (grep de imports do removido).
- Regressão direcionada (node_modules emprestado, VM sob carga, corridas
  com timeout declaradas): api 9 + parser 10 verdes; claims 6 + smoke 2
  verdes; dashboard-smoke Overview 1 verde. VoiceHubView/LiveSupervisor/
  NotificationCenter/Overview widgets: NÃO reexecutados nesta fatia
  (timeout de VM) — prova no CI.
- Bloqueio backend 503 `MODULE_NOT_READY` preservado (gate intocado).
- Dependências de package.json não removidas (volta ao 00/Marcelo se
  alguma só servia ao arquivado).

Regressão dos preservados pós-arquivamento (2026-12-13): VoiceHubView 6/6,
NotificationCenter + overviewMetrics 17/17, LiveSupervisor +
overviewWidgets + overviewSections 44/44 — verdes em corridas direcionadas
(node_modules emprestado). Fecha a lacuna declarada acima; typecheck
completo/build seguem prova do CI.

Dependências pós-arquivamento (2026-12-13): das deps citadas no código
arquivado, só `@xyflow/react` (^12.12.1, package.json:158) ficou sem nenhum
importador em `src/`/`tests/`/`scripts/` — era exclusiva do Studio. As demais
(react, react-router-dom, lucide-react, framer-motion, motion, recharts,
zustand via useSessionStore, @opentelemetry/api, vitest/testing-library)
seguem em uso vivo. Remoção de `@xyflow/react` do package.json/lock NÃO foi
feita: volta ao 00/Marcelo (§15), lote próprio com CI.

Overview restante (2026-12-13): interactions + telemetria-ia 17/17 verdes
pós-arquivamento. Ressalva registrada: o Overview preservado ainda navega
para o formulário de agente arquivado ("Criar Agente") — reaproveitamento
seletivo precisa decidir o destino dessa ação antes de rotear o Overview;
não corrigido neste lote para não inventar destino.

Design-system restante (2026-12-13): index + tokens (×2) + useReducedMotion
63/63 verdes. Com isso, todos os arquivos de teste preservados no escopo
foram executados pós-arquivamento em corridas direcionadas.

Lint do escopo preservado (2026-12-13): biome lint nos 40 arquivos mantidos
— 0 erros, 12 warnings pré-existentes (ex. useImportType no Visualizer).
Warnings não corrigidos neste lote para não misturar com o arquivamento.

Verificação da preservação (2026-12-13): tag
`arquivo/voice-hub-orfaos-2026-12-13` e branch
`arquivo/voice-hub-orfaos-branch-2026-12-13` existem neste clone, ambas em
`2616be2a` (pré-remoção). Continuam locais — subir junto da publicação.

Manifesto reverificado (2026-12-13): extração limpa da tag de preservação
em /tmp e `sha256sum -c` do manifesto — 94/94 arquivos OK.

Claims da landing reverificados (2026-12-13): guarda de claims 6/6 verde
sobre o topo pós-arquivamento — sem 99.98, 24/7, sem supervisão humana,
LiveKit ou ElevenLabs na landing viva.

moduleNotReady reverificado (2026-12-13): parser do gate 503 10/10 verde
no topo pós-arquivamento.

API reverificada (2026-12-13): voiceHub.api 9/9 verde no topo
pós-arquivamento — payload malformado e disponibilidade 3 estados.

VoiceHubView reverificada (2026-12-13): 6/6 verde no topo
pós-arquivamento — 3 estados, métrica sem dado, fontes que falham, a11y.

Lint reverificado (2026-12-13): 40 arquivos, 0 erros, 3 warnings
pré-existentes (tr role=button, especificidade CSS ×2).

Gate 503 reverificado (2026-12-13): `/api/voice-hub` segue em
`unavailableLegacyModule` (routes.ts:229) — bloqueio preservado, UI só
reflete o estado real.

Rotas vivas reverificadas (2026-12-13): `/landing-new` →
LandingInnovative (App.tsx:136) e `voice-hub/*` → VoiceHubView
(AppLayout.tsx:477), ambas preservadas.

Preservados recontados (2026-12-13): 40 arquivos no escopo Lena
(api/components/pages/hooks/lib/ui/store).

@xyflow/react reverificada (2026-12-13): segue sem importador em
src/tests/scripts e presente no package.json:158 — remoção segue decisão
do 00/Marcelo, lote próprio com CI.

Navegações do Overview preservado reverificadas (2026-12-13): seguem
apontando para rotas /dashboard/* arquivadas (Overview.tsx:203+) —
destino segue decisão de reaproveitamento, não inventado.

Warnings restantes reverificados (2026-12-13): tr role=button
(table.tsx:47) e CSS descendente (LandingInnovative.css) seguem —
correção exige decisão visual/estrutural.

Claims da landing reverificados (2026-12-13 13:08): 6/6 verdes
(node_modules emprestado, removido).

moduleNotReady reverificado (2026-12-13 13:13): 10/10 verdes
(node_modules emprestado, removido).

API reverificada (2026-12-13 13:18): 9/9 verdes
(node_modules emprestado, removido).

VoiceHubView reverificada (2026-12-13 13:23): 6/6 verdes
(node_modules emprestado, removido).

Lint reverificado (2026-12-13 13:28): 40 arquivos, 0 erros,
3 warnings pré-existentes.

Claims reverificados (2026-12-13 13:38): 6/6 verdes
(node_modules emprestado, removido).

Reaproveitamento seletivo — regressão (2026-12-13 13:40, despacho direto
Marks MSG-20261213-0363): LiveSupervisor + NotificationCenter 18/18
verdes (node_modules emprestado, removido). Blocos seguem preservados
sem rota; integração segue fatia própria com revisão de privacidade
(LiveSupervisor) e confronto Kiko 66/Paco 68 (NotificationCenter).

Cadeia 1/3 (2026-12-13 13:44): Overview widgets/metrics/sections
43/43 verdes (node_modules emprestado, removido).

Cadeia 2/3 (2026-12-13 13:46): design-system + tokens 63/63 verdes
(node_modules emprestado, removido).

API+moduleNotReady reverificados (2026-12-13 13:48): 19/19 verdes
(node_modules emprestado, removido). Base do despacho bd96af8e já
superada pela cadeia até 868c8a31; lote sobre o head vivo.

Cadeia2 1/3 (2026-12-13 14:00): View+claims 12/12 verdes.

Cadeia2 2/3 (2026-12-13 14:01): Overview interactions+telemetria 17/17 verdes.

Cadeia2 3/3 (2026-12-13 14:01): lint 40 arquivos, 0 erros, 3 warnings.

Cadeia3 1/3 (2026-12-13 14:08): View 6/6 verdes.

Cadeia3 2/3 (2026-12-13 14:09): API+moduleNotReady+claims 25/25 verdes.

Cadeia4 1/3 (2026-12-13 14:11): LiveSupervisor+NotificationCenter 18/18 verdes.

Cadeia4 2/3 (2026-12-13 14:12): Overview completo 60/60 verdes.

Cadeia5 1/3 (2026-12-13 14:19): design-system+tokens 63/63 verdes.

Cadeia5 2/3 (2026-12-13 14:20): superfícies vivas 31/31 verdes.

Cadeia5 3/3 (2026-12-13 14:21): lint 40 arquivos, 0 erros, 3 warnings.
