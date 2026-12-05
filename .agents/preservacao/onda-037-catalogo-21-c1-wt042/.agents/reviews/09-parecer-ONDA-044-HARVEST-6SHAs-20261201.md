# PARECER 09-SILAS — ONDA-044-B · Harvest de trabalho não commitado (4 branches, 6 SHAs)

Auditor (Agente 09): Silas — sessão Claude Code (desktop).
Agente Avaliado (ID): Executor 044-B (missão `B360-EXEC-044-HARVEST-20261201`).
Runtime do Avaliado: não declarado no relatório do harvest. O conteúdo dos swarms 60/70 é de sessões Antigravity (30/11); t02/t06 vêm de worktrees ONDA-034.
Natureza: **parecer de preservação íntegra**. Verifica se o que foi ancorado em branches é exatamente o que existia na origem, sem segredos ou PII e sem efeitos colaterais. **Não é** aprovação funcional nem autorização de integração ou publicação.
Data: 2026-12-01 · Missão: `AGENTE-09-20261201-HARVEST-044` · Fontes: `D:\PRESERVACAO\…\ONDA-044\RELATORIO-044-HARVEST.md` e `MANIFESTO-044-HARVEST-SHA256.csv`.

## SHAs auditados
| # | Branch | SHA | Pai | Origem |
|---|---|---|---|---|
| 1a | `harvest/044-b-swarm60-voz` | `d650c214a422fd62927334cc1e3ec68d8c060643` | `ae395c348e` | dangling `bb519d0d9a` (pai `ae395c348e`) |
| 1b | idem | `ebdc2fecf8221ccd11af94a35cb96583a82ce543` | `d650c214a4` | dangling `83e673e6a2` (pai `bb519d0d9a`) |
| 2a | `harvest/044-b-swarm70-ia-lgpd` | `0f5d7faa8d1c92df904ee1918e1361c337cd6797` | `ae395c348e` | dangling `ee025842f6` (pai `ae395c348e`) |
| 2b | idem | `7285f09e462dbcf17c6cfb8872d728e3fbafc4b7` | `0f5d7faa8d` | dangling `0d5f2169c7` (pai `ee025842f6`) |
| 3 | `harvest/044-b-onda034-t02-schedulers` | `49333b34068ac9f898038de45f871eb169eb74c3` | `2f7feeaa2c` | working tree `onda-034-t02` (HEAD `2f7feeaa2c`) |
| 4 | `harvest/044-b-onda034-t06-bitrix-e2e` | `6c6010a78db89ef2ba297f3e457e6d16b29bcf1f` | `2f7feeaa2c` | working tree `onda-034-t06` |

## Verificação independente executada pelo auditor
| Verificação | Método | Resultado |
|---|---|---|
| **Fidelidade dos swarms (prova mais forte)** | `git rev-parse <sha>^{tree}`, harvest × dangling original | **4/4 TREE-IDÊNTICA**: `bb519d0d9a`=`d650c214a4` (`a696922d…`), `83e673e6a2`=`ebdc2fecf8` (`65f6bf41…`), `ee025842f6`=`0f5d7faa8d` (`90b1bdcb…`), `0d5f2169c7`=`7285f09e46` (`05d23efc…`). Os pais são equivalentes (mesma base `ae395c348e`), então a cópia de arquivo inteiro **não reverte** nada da candidata. Os 4 dangling ficam ancorados e saem do risco de `git gc` |
| Manifesto | 70 linhas do CSV: SHA-256 do blob em `<destino_sha>:<arquivo>`, prefixo do blob e tamanho em bytes | **70/70 OK** |
| Cobertura do manifesto | arquivos alterados em cada commit × linhas do CSV daquele SHA | **exata** nos 6 commits (36, 7, 16, 6, 4, 1) |
| Origem t02/t06 | SHA-256 atual dos arquivos na origem (só leitura) × manifesto; origem sem CR × destino | 5/5: origem **inalterada** desde o harvest e **igual ao destino** (diferença só CRLF→LF) |
| Exclusões declaradas em t02 (5 arquivos) | comparação de blob com as refs citadas | `outboundSync.ts`, `outboundSync.test.ts` e `baileys.client.ts` **idênticos** em `onda-035/*` e `fix/pend140-*`; `whatsapp.service.ts` **superado** (+50/−0 em `onda-035/privacidade-whatsapp`); `whatsapp.service.send.test.ts` superado (+85; os 4 "−" são o mesmo `import` reorganizado). **Nada perdido** |
| Segredos | Gitleaks 8.30.1, **regras padrão sem allowlist** (modo mais estrito), `ae395c348e..ebdc2fecf8`, `ae395c348e..7285f09e46`, `2f7feeaa2c..49333b3406`, `2f7feeaa2c..6c6010a78d` | **no leaks found** nos 4 ranges |
| PII | regex de e-mail, CPF, CNPJ formatado e telefone BR sobre as linhas adicionadas | só sintéticos (`*@example.com`, `*@org.com`, `a@x.com`, `+5511987654321`, `+551100000000`); nada nos ranges da swarm-70, t02 e t06 |
| `marketIntelligenceSampleData.ts` (novo na 2a) | contagem de CNPJs/razões sociais/refs na base × após o split | **extração** do bloco que já existia inline em `marketIntelligenceCompany.service.ts` na base: os mesmos 12 CNPJs, sem dado novo |
| Conteúdo t02 | leitura do diff (+46/−0) | wiring de `startRetentionScheduler`/`startSlaScheduler` em `worker.ts` e no bootstrap, atrás de `VOICE_HUB_SCHEDULERS_ENABLED` (padrão `false`), com teste de shutdown |
| Conteúdo t06 | leitura | teste de integração com dados sintéticos, contexto de tenant (`requestContext.run`) e limpeza por `organizationId` |

## Remoção de exceções em `HOTSPOT_EXCEPTIONS.md` (atenção especial do 00)
Regra do gate `scripts/architecture/check-hotspots.ts` (base `ae395c348e`): `HARD_LIMIT_LINES = 1000`, `WARN_LIMIT_LINES = 700`. A contagem é `content.split('\n').length` sobre `src/**/*.{ts,tsx}` + `server.ts` + `worker*.ts`, excluindo testes e `.d.ts`. Medido do mesmo jeito sobre os blobs.

| Commit | Exceção removida | Linhas na base `ae395c348e` | Linhas na árvore do commit | Legítima? |
|---|---|---|---|---|
| `ebdc2fecf8` | `src/features/voice-hub/components/design-system/index.tsx` (limite 1200) | 1099 | **633** (split em `feedback/modal/table/tabs.tsx`) | **Sim** |
| `ebdc2fecf8` | `src/lib/voice-hub/services/workflowRuntimeService.ts` (limite 1500) | 1437 | **542** (split em `workflowRuntimeNodes.ts`/`workflowRuntimeShared.ts`) | **Sim** |
| `7285f09e46` | `src/features/intelligence/routes/intelligence.routes.ts` (limite 1100) | 1054 | **934** (split em `report.routes.ts`) | **Sim** (fica em aviso, 700–1000) |
| `7285f09e46` | `src/features/market-intelligence/server/marketIntelligenceCompany.service.ts` (limite 1020) | 1016 | **620** (split em `marketIntelligenceSampleData.ts`) | **Sim** |

Também nenhum arquivo novo ou alterado nos deltas passa de 1000 linhas. Avisos: `AIPendingActionsInbox.tsx` com 937 e `intelligence.routes.ts` com 934. Conclusão: **as remoções são legítimas, e só dentro da própria branch.** Cada uma depende do split de código feito no commit 1 da mesma branch (`d650c214a4`/`0f5d7faa8d`) e não vale aplicada isoladamente.

## Achados e Pendências
| # | Classe | Achado |
|---|---|---|
| H1 | Integração | As duas branches editam blocos vizinhos do mesmo `HOTSPOT_EXCEPTIONS.md`, a partir da mesma base. Juntar as duas vai gerar conflito, que deve terminar com **as 4 exceções removidas**. Cada branch, sozinha, mantém as 2 exceções da outra, que passam a ficar "stale" (o checker só avisa). |
| H2 | PRÉ-EXISTENTE | As **9 exceções restantes** no documento das duas branches têm `Reavaliar até: 2026-11-30`, já vencidas em 01/12. O `check-hotspots` reprova exceção vencida, então o gate de hotspots fica vermelho na base `ae395c348e` e nestas branches por isso, independentemente do harvest. Dono: Agente 00 / donos das exceções (renovar com confirmação do dono ou modularizar). |
| H3 | Integração | `49333b3406` (t02) altera `worker.ts` e `src/bootstrap/workers.ts`, como a ONDA-021 `99b28068eb` e o PEND-171 `2d3d3e5651`. Integrar exige resolver conflitos mantendo todos os registros. |
| H4 | Escopo de teste | Testes, `tsc`, lint e `format:check` **não foram executados** por este parecer: é de preservação, e o health gate das worktrees está reprovado pelo `index.lock` parado em `D:\Github\Birthub-360\.git\index.lock` (01/12 11:59). A homologação funcional de cada branch é etapa posterior. |
| H5 | Ambiente | O relatório registra o `index.lock` parado em `.git/worktrees/onda-034-t02/` (12:16:35) e a worktree abortada `exec-044-harvest-swarm60`, sem remoção. Correto. Decisão humana. |
| H6 | Dados (pré-existente) | `marketIntelligenceSampleData.ts` traz 12 empresas reais (dados públicos de CNPJ) usadas como fallback de amostra no serviço de Market Intelligence. Isso já existia na base. Verificar se o fallback pode aparecer como dado real em produção (B-06 / AGENTS.md §25) fica para o dono (Squad 70/43). |
| H7 | Processo | O runtime do executor 044-B não está identificado no relatório. Registro para rastreabilidade (independência do auditor: este parecer roda em Claude Code). |

## Decisão (por SHA) — preservação
| SHA | Decisão |
|---|---|
| `d650c214a4` | **APROVADO** (preservação íntegra; tree idêntica a `bb519d0d9a`) |
| `ebdc2fecf8` | **APROVADO** (tree idêntica a `83e673e6a2`; remoção de 2 exceções legítima na branch; H1/H2) |
| `0f5d7faa8d` | **APROVADO** (tree idêntica a `ee025842f6`) |
| `7285f09e46` | **APROVADO** (tree idêntica a `0d5f2169c7`; remoção de 2 exceções legítima na branch; H1/H2) |
| `49333b3406` | **APROVADO** (4/4 arquivos = origem; exclusões comprovadamente preservadas; H3) |
| `6c6010a78d` | **APROVADO** (1/1 = origem) |

Válido exclusivamente para os SHAs listados. **Não autoriza integração, merge, push nem publicação**: cada ref ainda exige homologação funcional (H4), análise de PII específica e autorização individual do humano.
