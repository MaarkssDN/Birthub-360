# ONDA-046 — Revisões especializadas (78 Oz · 99 Vito · 07 Íris)

Objeto: `onda-046/context-lean-validators` @ `65ccf68006` (código em `4cc21e5b69`). Todas somente leitura, runtime Claude. Nenhuma altera o parecer do 09 (Antigravity, APROVADO); são ressalvas registradas. NO-GO global mantido.

## 78 — Oz · FinOps — APROVADO COM RESSALVAS
Reproduziu 511 est. / 556 BPE (baseline 33.748 / 29.763; orçamento 3.000).
- **O1 OBRIGATÓRIO (texto):** o ganho de ~98% é do catálogo de **descrições**, não do contexto total. O piso real inclui `skill-triggers.json` (~1,9k tokens): ~2,4k, ≈ 93% de redução. Cada skill roteada custa ~2,5k tokens (AppSec ~4,4k). Por tarefa o ganho estimado é ~60–85%, não 98%. Estimativa derivada, não medida.
- **O2 OBRIGATÓRIO:** `check-skill-budget` deveria incluir `skill-triggers.json` no cálculo para o `--strict` refletir o piso real. (Mudança de código: exige novo commit e reauditoria.)
- OPCIONAL: chars/4 e cl100k não são o tokenizador Claude (português tende a +10–25%); tratar 556 como ~700 no pior caso (ainda < 3.000). `integration-audit` (~4,2k) e `release-readiness` (~3,4k) são caras no núcleo. Efeito do prompt caching pode reduzir o ganho em custo. Medir `usage` em sessão real e a taxa de falha de roteamento.
- DECISÃO HUMANA: ativar lean@1 em algum harness (hoje o ganho é teórico).

## 99 — Vito · AppSec — APROVADO COM RESSALVAS
Nenhum OBRIGATÓRIO nem BLOQUEIO REAL. Sem injeção de comando (`execFileSync('git', [...])` com args fixos), sem ReDoS (60k chars em 0,1 ms), sem rede, sem path traversal por entrada externa; gitleaks limpo; `js-tiktoken` 1.0.21 transitivo.
- OPCIONAL (médio): detector Unicode não cobre U+061C, U+115F/1160, U+3164, U+FFA0, U+034F, U+17B4/17B5, U+FE00–FE0F, U+E0100–E01EF, U+206A–206F, U+FFF9–FFFB, U+2028/2029, U+1D173, U+2800.
- OPCIONAL: allowlist de `tours.md` vale para o arquivo todo (preferir por linha/hash); escopo do Unicode exclui `src/`, `.github/workflows/`, `package.json`; detector de caminhos não cobre `/mnt/c/Users`, `/root`, `~usuario`; `.agents/skills` sombreia homônimas de `.claude/skills` sem aviso.
- DECISÃO HUMANA: política MCP sem regra de confirmação para MCP de escrita/rede e sem proibição de encadear saída de MCP em ações destrutivas; limite ≤ 2 MCPs segue advisory.
- NÃO EXECUTADO: `npm audit` / CVE de `js-tiktoken`; reexecução do vitest da onda.

## 07 — Íris · LGPD — APROVADO COM RESSALVAS
Sem e-mail, telefone, CPF, endereço ou caminho de usuário nos arquivos novos.
- **O2 OBRIGATÓRIO (leve):** `onda-046-catalogo-pessoal-sha256.json` mantém o SHA-256 de um arquivo de currículo (dado pessoal, B-13) e de um manual comercial. Hash de arquivo único permite confirmar posse do arquivo. Recomendação: id neutro (já feito, `curriculo-pessoal-01.pdf`) e guardar o hash fora do Git. Não bloqueia o gate.
- OPCIONAL: ids `ask-matt` e `setup-matt-pocock-skills` citam autor externo público; 4 dos 16 caminhos do baseline são nomes de usuário de máquina (3 em `evals/*/task.md` de `electron-playwright` e `playwright-snapshots`; 1 em `docs/orchestration/handoffs-verificacao/_pendentes36.json`) → handoff para os donos, sem editar agora; POLITICA_MCP item 6 sem lista de serviços aprovados.
- DECISÃO HUMANA: base legal, finalidade e retenção por escrito do catálogo pessoal (titular é o próprio humano) antes da cópia para `D:\Catalogo-Pessoal-Skills`.

## Pendências que exigem decisão humana
1. Aplicar ou não um commit corretivo (Oz O2, Íris O2, lacunas Unicode do Vito) — alteraria o conteúdo auditado e exigiria nova auditoria independente.
2. Ativar lean@1; scripts/CI em `package.json` (handoff aberto); executar a cópia das 23 skills pessoais.
