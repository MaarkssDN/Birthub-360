# Handoff — NP-O02-S03 · Voz B-07 (guarda anti-simulação)

- **Missão**: B360-MISSAO-NEXUS-PRIME-001 · Onda NP-O02 · Slot S03 (executor funcional Voz B-07)
- **Executor**: Devin (subagente) — ID funcional NP-O02-S03; ID real da matriz 64 (Tito) para o domínio `commands/`
- **Data**: 2026-12-04
- **Branch/worktree**: `devin/20261204-voz-b07` em `C:\Users\Marcelo\birthub-wt\devin-voz-b07`
- **Base/SHA**: `1aaebb82bc86bbafe7c1104cb9ddc3c7b14da2b3` (= origin/main no preflight; `git rev-parse HEAD` confirmado)
- **Gate**: EXEC somente escopo não destrutivo em isolamento; sem commit/push/merge (entrega diff a Tess)
- **Veredito técnico**: guarda anti-simulação restaurada no ponto que havia regredido (TRANSFER_CALL); pipeline B-07 do voice-hub íntegro no HEAD

## 1. Preflight (T01)

- `git rev-parse HEAD` → `1aaebb82bc86bbafe7c1104cb9ddc3c7b14da2b3` ✅
- `git status` limpo no início; worktree exclusiva; nenhum toque em `D:\Github\Birthub-360`.
- `node_modules` é symlink. **Atenção de ambiente**: o alvo original (`/d/Github/Birthub-360/node_modules`) está incompleto — 820 diretórios mas **sem `package.json` em nenhum pacote de topo e sem `.bin/`** (`vitest/package.json` ausente), o que quebra qualquer runner. Como `npm install/ci` é proibido, o symlink da worktree foi repontado para `/c/Users/Marcelo/birthub-wt/consol-prep/node_modules` (que por sua vez resolve para `valida-lote-3/node_modules`, instalação completa, vitest 4.1.12 — mesma versão do `package.json` `^4.1.12`). Somente leitura/execução; nenhum pacote instalado ou alterado. **Ação para o 00/Tess**: avaliar restaurar `.bin`/`package.json` do node_modules do checkout principal ou padronizar o alvo do symlink.

## 2. Auditoria do estado atual (T02/T03)

Dois stacks de comandos de voz coexistem:

### A. Pipeline voice-hub (`src/features/voice-hub/commands/`) — Agente 64 (Tito)
- `command.processor.ts` — `executeVoiceCommandWithCommit`: confirmação positiva (`confirmed: true`) **somente após** `dbRunner.mutate()` resolver; exceção → `success:false, confirmed:false` com erro real. Guarda anti-simulação **já presente no HEAD** (linhas 34-35, 50-57, 71-86): `DatabaseMutationRunner.simulation === true` → rejeitado antes de mutar, `simulated: true`, erro `EXECUTOR_SIMULATION_NOT_ALLOWED`.
- `voice-command-router.ts` — parse → autorização (`permission.guard`) → executor vinculado obrigatório (`executor_not_bound` se ausente) → confirmação ativa TTL/uso-único para comandos críticos → execução. Estados: `executed|failed|needs_confirmation|confirmation_cancelled|confirmation_expired|confirmation_denied|denied|ambiguous|incomplete|unrecognized|executor_not_bound`. **Sem call-site de produção** (contrato-futuro documentado no cabeçalho; wiring proposto em `.agents/handoffs/squad-60/64-para-60-voice-commands-wiring.md`).
- `stt-adapter.ts` — actor vem só da sessão autenticada; resultado STT não-final nunca executa; sem executor real → falha honesta.
- **Nenhum caminho que reporte sucesso sem execução** neste stack.

### B. Executor de voz em chamada (`src/features/voice/`) — usado por `sip-webrtc-bridge.service.ts` ← `webrtc-channel.service.ts` / `ai-voice-orchestrator.service.ts` (call-sites reais)
- `voice-command-executor.service.ts` executa SCHEDULE_MEETING/QUALIFY_LEAD/UPDATE_STATUS/OPT_OUT/SEND_PROPOSAL contra Prisma + auditoria — sucesso só após persistência.
- **REGRESSÃO B-07 encontrada**: `handleTransferCall` retornava `executed: true, verified: true` **sem nenhum executor SIP/telefonia conectado** — exatamente "afirmar execução sem executar". O patch de saneamento `c19912a8a9` ("fix(onda-013): … guarda B-07 TRANSFER_CALL …", 2026-11-29) existe em outras branches (`agente/00-onda-017-fixes`, `agente/102-candidata-format-tsc-verde`, etc.) mas **NÃO é ancestral do HEAD** (`git merge-base --is-ancestor` → NOT_IN_HEAD). A parte do `command.processor.ts` desse commit já estava no HEAD por outra via; a parte do `voice-command-executor.service.ts`, `types.ts` e os testes correspondentes estavam ausentes.
- `HANGUP` retorna `executed:true` e dispara `terminateSession` real (cleanup + Activity + audit) — efeito real, mantido.
- `SipWebRtcBridgeService.handshake` gera token LiveKit sintético (`livekit-jwt-${uuid}`) e `serverUrl` default — observação registrada como risco adjacente (handshake não verifica provider), **fora do escopo cirúrgico B-07 de comandos**; não alterado.

## 3. Alterações aplicadas (diff não commitado — 4 arquivos, +90/−4)

Restauração fiel do patch `c19912a8a9` nos pontos que faltavam:

| Arquivo | Mudança |
|---|---|
| `src/features/voice/types.ts` | `simulated?: boolean` em `VoiceCommandExecutionResult` |
| `src/features/voice/voice-command-executor.service.ts` | `handleTransferCall` fail-closed: `parameters.simulation === true` → `EXECUTOR_SIMULATION_NOT_ALLOWED`; sem executor SIP real → `executed:false, verified:false, simulated:true, error:'TRANSFER_CALL_EXECUTOR_NOT_CONNECTED'` (nunca mais `executed:true` sem efeito). + ordenação de import exigida pelo Biome (`type AuditAction, AuditService`) |
| `tests/unit/features/voice-hub/commandProcessor.test.ts` | +1 teste: runner `simulation:true` rejeitado antes de `mutate` (guarda já existente no HEAD estava sem teste) |
| `tests/unit/features/voice/voice-command-executor.test.ts` | +2 testes: TRANSFER_CALL em modo simulação e TRANSFER_CALL sem executor SIP → ambos fail-closed |

## 4. Testes executados (T06/T07)

Comando (worktree, `vitest.unit.config.ts`, vitest 4.1.12):
```
./node_modules/.bin/vitest run -c vitest.unit.config.ts <arquivos>
```

| Suíte | Resultado |
|---|---|
| `tests/unit/features/voice/voice-command-executor.test.ts` | **7/7 PASS** (inclui 2 novos B-07) |
| `tests/unit/features/voice-hub/commandProcessor.test.ts` | **4/4 PASS** (inclui novo teste de runner simulado; positivo, negativo commit-fail, contexto) |
| `tests/unit/features/voice-hub/voiceCommandContract.test.ts` | **7/7 PASS** |
| `src/features/voice-hub/commands/__tests__/voiceCommandRouter.test.ts` | **20/20 PASS** (todos os estados intermediários) |
| `tests/unit/features/voice/sip-webrtc-bridge.test.ts` | **3/3 PASS** |

Execução combinada inicial teve 1 flake de infra (`Timeout waiting for worker to respond` — pool threads, contenção de host); rerodado isolado → PASS. Não é falha de teste.

Outros gates:
- `./node_modules/.bin/tsc --noEmit` → **exit 0** (repo inteiro).
- `./node_modules/.bin/biome check` nos 4 arquivos → **exit 0** (após fix de ordenação de import; warning de schema-version 2.5.11 vs esperado 2.6.8 é preexistente do ambiente).

## 5. Cobertura da guarda (critério verificável)

- Positivo: comando executa e confirma **somente após** mutação real mockada resolver (`commandProcessor.test.ts` teste 1; `voice-command-executor.test.ts` SCHEDULE_MEETING/QUALIFY_LEAD/OPT_OUT/SEND_PROPOSAL).
- Negativo provider/DB down: `mutate` rejeita → `confirmed:false` + erro; TRANSFER_CALL sem SIP → `executed:false` + `TRANSFER_CALL_EXECUTOR_NOT_CONNECTED`.
- Simulação explícita: runner `simulation:true` e `parameters.simulation:true` → rejeitados antes de qualquer efeito, `simulated:true`, erro `EXECUTOR_SIMULATION_NOT_ALLOWED`.
- Estados intermediários: router cobre `needs_confirmation`, `confirmation_expired/denied/cancelled`, `denied`, `ambiguous`, `incomplete`, `unrecognized`, `executor_not_bound` (20 testes).

## 6. Riscos, limitações e bloqueios

- **Risco residual (não alterado, fora do escopo)**: `SipWebRtcBridgeService.handshake` fabrica credencial LiveKit sintética e não verifica disponibilidade do provider SIP/LiveKit — handshake pode reportar `success:true` sem provider real. Recomendo handoff ao Agente 61 (Nando — SIP/provedores) / 60 para avaliação fail-closed de handshake.
- Pipeline voice-hub/commands não tem call-site de produção (contrato-futuro) — wiring depende de outros donos; registrado desde 2026-11-24.
- `HANGUP` retorna `executed:true` com efeito real via `terminateSession`; mensagem "registrado com sucesso" é honesta o suficiente, mantido.
- Ambiente: node_modules do checkout principal quebrado (sem package.json/.bin) — ver §1; pode bloquear outros executores que assumam `npm run test:unit` funcional.
- Flake de worker threads observado 2× em host sob contenção; rerod isolado passa.

## 7. Proposta de commits (para Tess — não executados)

Sugestão de commit atômico único (escopo B-07):
```
fix(voz-b07): restaura guarda anti-simulação fail-closed em TRANSFER_CALL e cobertura de testes
```
Arquivos: os 4 listados em §3. Rollback: `git checkout -- <arquivos>` (diff puramente aditivo; nenhum comportamento de sucesso foi enfraquecido — apenas caminhos de falso-positivo eliminados).

## 8. Disposição

- Alterações **não commitadas** na worktree `devin-voz-b07`, prontas para revisão do diff por Tess/Silas.
- Sem operações Git de escrita realizadas; sem chamadas reais de voz/SIP; sem dados reais; waivers intactos.
- Aguardando: revisão independente (Silas), commit via Tess, e decisão do 00 sobre o item de ambiente node_modules e o risco residual de handshake.
