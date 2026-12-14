# Voice Hub UI — pilha Lena 65 (mapa de publicação)

Base: `a3ae71310f` (main, merge #811). Uma única pilha linear; cada commit
teve G4 do Silas 09 APROVADO COM RESSALVAS no SHA exato. Publicação/merge
pela regra 007 (Tess): publicar o topo da pilha cobre todos os commits;
CI verde no head exato + G4 já registrado por commit. Aceite visual segue
ressalva aberta em todos os pareceres.

| # | SHA | Branch | Entrega |
|---|---|---|---|
| 1 | `bd18e5eb` | `agente/65-voice-hub-ui` | Desenho UI (superfícies vivas, árvore órfã, fatias) |
| 2 | `fb9d1b18` | `agente/65-voice-hub-ui` | Fatia A: disponibilidade real, sem sucesso fabricado, landing honesta |
| 3 | `decc3753` | `agente/65-voice-hub-ui-tests` | Testes 3 estados + crash `recentRuns` |
| 4 | `fbfefabb` | `agente/65-landing-honesta-tests` | Guarda de claims da landing + parser `moduleNotReady` |
| 5 | `459bc438` | `agente/65-voice-hub-acoes-honestas` | Métrica sem dado = `—`, nunca zero |
| 6 | `199c6a13` | `agente/65-voice-hub-vazios-honestos` | Fonte que falhou ≠ lista vazia real |
| 7 | `c625dd2f` | `agente/65-voice-hub-a11y` | A11y da tela viva |
| 8 | `16bc96af` | `agente/65-voice-hub-pilha` | Este mapa |
| 9 | `40cc5609` | `agente/65-voice-hub-prova-pilha` | Prova conjunta 31 testes |
| 10 | `b8bf7a22` | `agente/65-voice-hub-discador-guard` | Guard do discador/supressão |

Fora da pilha, de propósito: inventário da árvore órfã `76d91b0e`
(branch `agente/65-arvore-orfa-inventario`, G4 aprovado com ressalvas) —
remoção/arquivamento é Fatia B e aguarda Marcelo nomear os blocos.

Gates locais declarados por commit nos recibos à Astra: testes
direcionados verdes e biome lint sem erros nos arquivos tocados
(node_modules emprestado de clone irmão, removido após cada corrida).
Typecheck completo, build e aceite visual NÃO executados localmente —
prova no CI da publicação.

Prova conjunta no topo (2026-12-13): `voiceHub.api.test` 9 + `moduleNotReady.test`
10 + `LandingInnovative.claims.test` 6 = **25/25** numa corrida; `VoiceHubView.test`
**6/6** na corrida do commit `c625dd2f`. Total da pilha: 31 testes novos verdes
localmente (node_modules emprestado, declarado). CI segue sendo a prova completa.
