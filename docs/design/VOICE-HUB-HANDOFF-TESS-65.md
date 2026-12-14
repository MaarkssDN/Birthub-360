# Handoff Lena 65 → Tess 94 — publicação da pilha Voice Hub UI

- **Publicar:** topo da pilha `agente/65-voice-hub-pilha-final` (`bb2799a1`)
  ou branch sucessora que o contenha. Um PR rascunho cobre os 11 commits
  sobre `a3ae71310f`. Diff: 9 arquivos, +587/−82.
- **Não publicar:** `agente/65-arvore-orfa-inventario` (`76d91b0e`) — Fatia B,
  aguarda Marcelo nomear blocos.
- **G4:** Silas 09 APROVADO COM RESSALVAS em cada SHA (mapa em
  `VOICE-HUB-PILHA-65.md`). Ressalvas abertas: aceite visual, typecheck
  completo/build provam no CI.
- **Merge:** regra 007 — CI verde no head exato + G4 registrado. Skipped
  não é verde. Produção NO-GO inalterado.

## Título sugerido do PR

`fix(voice-hub): superfícies vivas honestas — disponibilidade real, sem sucesso fabricado, landing sem promessa indisponível`

## Corpo sugerido

Verdade das superfícies vivas do Voice Hub (Lena 65, desenho `bd18e5eb`):
disponibilidade derivada da resposta real do backend (ready/not-ready 503/
unknown), cliente de API sem sucesso fabricado em payload malformado,
landing viva sem SLA 99.98%/24-7 sem supervisão, métricas e listas sem
zero/vazio presumido, a11y e guard do discador. 31 testes novos.
Árvore órfã (90% do escopo) intocada — destino aguarda decisão do Marcelo.

Verificação da pilha (2026-12-13): cadeia linear de 12 commits sobre
`a3ae71310f`, pai de cada commit é o anterior, sem merge commits. Arquivos
tocados: 10 (3 docs em `docs/design/`, 3 superfícies vivas, 4 testes) —
nenhum arquivo da árvore órfã/Fatia B.

Atualização pós-arquivamento (2026-12-13): topo da pilha `4f240b96`,
16 commits sobre `a3ae71310f`, diff total 108 arquivos +785/−21.152
(inclui arquivamento aprovado por Marcelo `ae49e8cb`, regressão dos
preservados `b1b26a7d` e deps órfãs `4f240b96`, todos com G4 do Silas
APROVADO COM RESSALVAS). Ao publicar, subir também a tag
`arquivo/voice-hub-orfaos-2026-12-13` e a branch
`arquivo/voice-hub-orfaos-branch-2026-12-13` (preservação pré-remoção,
hoje só locais neste clone).

Atualização final (2026-12-13): topo `1f882887`, 24 commits sobre
`a3ae71310f`, diff 116 arquivos +821/−21.162. Todos os testes preservados
executados pós-arquivamento; biome lint do escopo com 3 warnings
pré-existentes restantes (tr role=button e especificidade CSS da landing),
que exigem decisão visual/estrutural. Publicar este topo + tag/branch de
preservação.

Topo atualizado (2026-12-13): `9d2660c8`, 32 commits sobre `a3ae71310f`,
diff 116 arquivos +852/−21.162. Reverificações recentes: claims 6/6,
moduleNotReady 10/10, API 9/9, VoiceHubView 6/6, lint 0 erros/3 warnings.

Atualização 2026-12-13 12:57: topo a62ac33c, 38 commits sobre a3ae71310f,
116 arquivos +875/−21.162. Publicar topo + tag/branch de preservação.

Atualização 2026-12-13 13:33: topo 05874caf, 45 commits sobre a3ae71310f,
116 arquivos +897/−21.162. G4 aprovado c/ ressalvas até 36f64a08.

Cadeia 3/3 (2026-12-13 13:47): topo f72d6aa1, 50 commits sobre a3ae71310f,
116 arquivos +915/−21.162.

Cadeia3 3/3 (2026-12-13 14:09): topo d3d2c372, 56 commits, 116 arq. +929/-21.162.

Cadeia4 3/3 (2026-12-13 14:13): topo 681913fc, 60 commits sobre a3ae71310f, 116 arq. +938/-21.162 (medição pré-commit).
