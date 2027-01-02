# Voice Hub UI — desenho (Agente 65 Lena)

Registro: clone isolado `~/workspace/birthub360-lena-voice-hub-ui` (worktree),
branch `agente/65-voice-hub-ui`, base `a3ae71310f151d315f12bf78cb2b85b02208706d`
(merge #811), lock: Lena 65 único editor de `ui/`, `components/`, `pages/`,
`store/`, `hooks/`, `lib/`, `api/` de `src/features/voice-hub/**` (divisão do
Squad 60 em `src/features/voice-hub/AGENTS.md`). Desenho somente; nenhum código
editado, nenhum gate executado, sem push/PR/merge, R$ 0, sem dado real.
Revisão pedida: Aurora 60 (coordenação de voz). G4 Silas 09 no SHA exato quando
virar código (regra 007).

## 1. Inventário medido na base

Escopo da Lena: 124 arquivos, ~28.192 linhas TS/TSX, 29 arquivos de teste.

| Área | Arquivos | Linhas | Testes |
| --- | ---: | ---: | ---: |
| `components/` | 67 | 12.543 | 18 |
| `pages/` | 37 | 11.764 | 7 |
| `store/` | 14 | 2.978 | 4 |
| `hooks/` | 2 | 594 | 0 |
| `api/` | 1 | 199 | 0 |
| `lib/` | 2 | 71 | 0 |
| `ui/` | 1 | 43 | 0 |

## 2. Só duas superfícies são alcançáveis

Busca de importadores fora de `src/features/voice-hub/**` encontra exatamente
dois pontos de entrada:

1. `src/App.tsx:65-66,136` — rota pública `/landing-new` →
   `pages/LandingInnovative.tsx` (710 linhas).
2. `src/components/layout/AppLayout.tsx:336-338,477` — rota autenticada
   `voice-hub/*` → `components/VoiceHubView.tsx` (638 linhas), fora da
   navegação (`NAV_HIDDEN_TABS`, `tabMeta.ts:239,261`), alcançável só por
   deep-link.

Todo o resto é árvore órfã hoje: as 22 páginas de `pages/Dashboard/**`
(7.937 linhas, incl. `VoiceStudio`, `Overview`, `Telephony`, `Billing`),
`pages/Landing.tsx` + `components/landing/**` (só importados pela própria
`Landing.tsx` órfã), `pages/Login.tsx`, `Register.tsx`, `Playground.tsx`,
`Results.tsx`, o Studio inteiro (`components/studio/**` + `store/**`), `Sidebar`,
`CommandPalette`, `LiveSupervisor`, `NotificationCenter`, `GlobalHelpCenter` e
os hooks. Nenhum importador de rota os alcança. Consequência: testes verdes
nessa árvore (29 arquivos) provam código que o usuário não vê, e o custo de
manutenção/lint/typecheck é pago sobre ~26 mil linhas inalcançáveis.

## 3. Lacunas confirmadas (arquivo:linha)

- **L1 — Disponibilidade hardcoded na UI.** `VoiceHubView.tsx:38`
  `VOICE_MODULE_NOT_READY = true` é constante de build, não checagem real. O
  próprio comentário (`:29-37`) manda trocar por checagem real quando o gate
  reabrir. Risco simétrico: se o backend reabrir, a UI continua dizendo 503;
  se fechar de novo, a UI disca e recebe erro. Já existe parser pronto e sem
  uso nesta tela: `lib/moduleNotReady.ts` (`isModuleNotReadyPayload`,
  `readModuleAvailabilityError`) — zero importadores em `VoiceHubView`.
- **L2 — Landing promete o que a decisão de Marcelo proíbe anunciar.**
  Decisão registrada: landing só divulga capacidades disponíveis ao cliente
  hoje. `LandingInnovative.tsx:562,610` anuncia "SLA 99.98% com redundância
  geográfica", `:440,492` "24/7 sem supervisão humana"; a árvore órfã
  `components/landing/IntegrationsGrid.tsx:38-40` anuncia "LiveKit Voice
  Engine" e `ProductModulesSection.tsx:84` "Livekit / ElevenLabs", enquanto o
  inventário do Nando 61 confirmou zero código lendo `LIVEKIT_*` e token/sala
  fabricados na bridge. A rota viva é `/landing-new`; corrigir só a órfã não
  resolve.
- **L3 — `api/voiceHub.api.ts` fabrica sucesso em resposta malformada.**
  `callLead` devolve `{ status: 'accepted' }` quando a resposta não traz
  `status` nem `data` — a UI então mostra toast "Ligação iniciada com sucesso"
  (`VoiceHubView.tsx:115`) sem prova. `getConnections`/`getSuppressions`/
  `get3CXConnections` devolvem `[]` para payload inesperado (indistinguível de
  tenant vazio) e `getVoiceCall` faz cast cego do payload. Contradiz o
  princípio já aplicado no mesmo arquivo (`getConnections` propaga throw para
  não fingir estado vazio).
- **L4 — Fetch direto espalhado.** 65 chamadas `fetch(`/`api.*` em 27 arquivos
  de `pages/`, `components/`, `hooks/` e `store/` fora de `api/voiceHub.api.ts`:
  cada página órfã monta URL, header e parsing próprios, sem o tratamento de
  `MODULE_NOT_READY` de `lib/moduleNotReady.ts`. Se o Dashboard voltar a ser
  roteado, volta sem contrato único de erro/disponibilidade.
- **L5 — Duplicações dentro do escopo.** `components/` ×
  `components/design-system/`: `ThemeContext.tsx` e `useReducedMotion.ts`
  idênticos byte a byte; `CommandPalette.tsx` (602 linhas ×2),
  `ErrorBoundary.tsx` e `tokens.ts` divergentes. `pages/Playground.tsx` ×
  `pages/Dashboard/Playground.tsx` e `pages/Results.tsx` ×
  `pages/Dashboard/Results.tsx` divergentes. Correção em uma cópia não chega à
  outra (a lacuna de reduced-motion do toggle in-app achada pela Mia 35 é
  exemplo do custo).
- **L6 — Superfícies vivas sem teste.** Zero testes para `VoiceHubView.tsx`,
  `LandingInnovative.tsx`, `api/voiceHub.api.ts`, `hooks/**`, `ui/**` e
  `lib/moduleNotReady.ts`. Os 29 testes existentes cobrem majoritariamente a
  árvore órfã.
- **L7 — Identidade Genesis parcial.** Tokens Genesis existem só em
  `components/design-system/tokens.ts:63-70` (#00D4FF/#FF2D9B/#FFC107) e num
  ponto do `Sidebar.tsx:254-271` (órfão). A tela viva `VoiceHubView` é
  dark fixa (`bg-slate-950`, `text-cyan-300`, sem tema claro) e a landing usa
  CSS próprio (`LandingInnovative.css`). Sem decisão nova: aplicar a hierarquia
  Genesis ratificada quando a fatia de UI for despachada; não redesenhar por
  conta própria.
- **L8 — Mock honesto, mas presente.** `TestSimulatorModal.tsx:160,284,298` e
  `simulationActions.ts:163` declaram mock/simulação local — correto pela
  regra de não simular sucesso; manter a declaração se o Studio for roteado,
  nunca apresentar como runtime real. `CommandPalette.tsx:280` oferece
  "alerta de falha de conexão simulada" nas duas cópias.

## 4. Desenho em fatias (ordem proposta)

- **Fatia A — verdade das superfícies vivas (sem depender do gate).**
  1. `VoiceHubView`: substituir a constante por disponibilidade derivada da
     resposta real (usar `lib/moduleNotReady.ts`); banner e discador refletem
     o estado medido, com teste dos três estados (pronto, 503, erro de rede).
  2. `api/voiceHub.api.ts`: payload malformado vira erro explícito, nunca
     `accepted`/`[]` fabricado; testes de contrato sintéticos do cliente.
  3. `LandingInnovative` (`/landing-new`): retirar SLA 99.98%/24-7 sem
     supervisão e qualquer capacidade não disponível hoje; texto final passa
     pelo aceite de oferta (Silas registra no parecer).
- **Fatia B — destino da árvore órfã (decisão Aurora 60/Marcelo).** Para cada
  bloco (Dashboard, Studio+store, landing antiga, Login/Register, Sidebar/
  CommandPalette/LiveSupervisor): rotear atrás do gate com contrato da Fatia A,
  ou aposentar removendo código+testes. Não manter terceira opção silenciosa
  (código morto testado). Remoção é destrutiva: só com ordem expressa nomeando
  os blocos.
- **Fatia C — deduplicação.** Uma cópia canônica de ThemeContext/
  useReducedMotion/CommandPalette/ErrorBoundary/tokens (a de
  `design-system/`), imports apontados, testes das duas cópias fundidos.
  Depende da Fatia B para não deduplicar código que será aposentado.
- **Fatia D — contrato único de dados.** Páginas que sobreviverem à Fatia B
  consomem só `api/voiceHub.api.ts` (ou módulos `api/` por domínio), com
  `MODULE_NOT_READY` tratado num lugar só; fetch direto proibido por lint
  direcionado se houver regra equivalente no repo.

## 5. Fora de escopo / decisões que voltam

- Reabrir o `legacyModuleGate` (backend, Agente 12/00) — a UI só passa a
  refletir o estado real.
- LiveKit/WebRTC (Nando 61), gravação/retenção (Sol 62), comandos de voz
  (Tito 64), templates/PII (Teca 67): a UI consome o que eles entregarem.
- Roteamento ou aposentadoria do Dashboard/Studio (Fatia B) e qualquer remoção
  de código: decisão de Marcelo via Astra.
- Texto comercial final da landing: aceite de oferta, não decisão da Lena.

## 6. Evidência e gates quando virar código

Por fatia: SHA local na branch `agente/65-voice-hub-ui`, testes direcionados
das superfícies tocadas (sintéticos), typecheck/lint do escopo ou declaração
honesta de não executado, prova visual das duas rotas vivas quando a Fatia A
tocar layout, e G4 do Silas 09 no SHA exato antes de qualquer publicação
(regra 007). Sem push/PR/merge neste desenho.
