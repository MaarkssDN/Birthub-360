# MISSAO_ATIVA — AGENTE 00 (ASTRA) · REAUDITORIA GERAL + RODADA DE CORREÇÃO PÓS-PARECERES

- MISSÃO_ID: B360-AGENTE00-REAUDITORIA-GERAL-20261130
- PAPEL: Agente 00 (Astra) — COORDENAÇÃO (Devin Desktop)
- AUTORIZAÇÃO: orquestrador humano, nesta sessão (30/11): "assume o papel do agente 00 e chame o agente 09 para fazer as auditorias independentes de tudo que está pendente... chame os agentes responsáveis para saná-los... só termine quando tudo estiver aprovado corrigido e sem ressalvas"
- INÍCIO: 2026-11-30 (horário local)
- EXPIRAÇÃO: +4h — renova a cada marco
- REGIME: COORDENAÇÃO — este agente não executa correção de código; despacha executores por domínio e auditoria independente ao 09-Silas. Escrita própria só em `.agents/` (locks, handoffs, runs) e artefatos centrais autorizados.
- Continuidade: dá sequência ao lock CORRECAO (`MISSAO_ATIVA-AGENTE-00-20261130-CORRECAO.md`, EM_EXECUCAO) e ao lock de reauditoria do 09 (`MISSAO_ATIVA-AGENTE-09-20261130-REAUDITORIA.md`, EM_EXECUCAO, sem relatório até o momento). Se a sessão Claude do 09 ainda estiver viva, este despacho a substitui por ordem direta do humano nesta sessão; registrar divergência se ambos reportarem.
- ESCOPO AUTORIZADO:
  1. Reauditoria independente (09-Silas) dos SHAs corrigidos da rodada P2:
     - base 41-Cadu `90eec7a5a77891e09c09d4bf2a1e971ab72b2d99`
     - ONDA-020 94-Tess `523799c55dde7a3aa4559b44a184c32b6b8f4341`
     - ONDA-021 50-Atlas `99b28068ebd8fe16900bf6e371bc1c2b385fd1b0`
     - ONDA-023 03-Nina `465f2af6d616f067f75b8f0b700021cd3cc60a0d`
     - PEND-171 59-Ruy `054003993ac1d48df4046dbda82d4acece213b80`
     - ONDA-022 `e7f5dd9a5a72c4bee05c27ae3c83357c34f4ae5b` (novo HEAD de `onda-022/p2-privacidade`; substitui o SHA pendente do relatório 44-crlf que não existe)
  2. Varredura dos pareceres 09 já emitidos (1 APROVADO, 6 REPROVADO) + achados transversais.
  3. Despacho imediato dos agentes donos para sanar cada pendência apontada.
  4. Reauditoria dos novos SHAs até parecer APROVADO sem ressalvas.
- FORA DO ESCOPO (exige humano/governança): ONDA-037 (onda não autorizada; exige autorização humana + dono 21-Zara); publicação/merge/push/deploy de qualquer ref; remoção de worktrees/branches; registro do worker PEND-171 em entrypoint (23-Pina — decisão posterior); rotação de credenciais PEND-132; deliberações B1–B6.
- PROIBIÇÕES: sem merge, push, deploy, force-push, reset, clean, prune, gc; sem exclusão de locks/worktrees; sem edição de código de produção por este agente.
- ENTREGÁVEL: pareceres `.agents/reviews/09-*` + resumo `.agents/runs/20261130-agente09-reauditoria.md`; correções despachadas com handoffs; estado consolidado ao final.
- STATUS: SUSPENSA (2026-11-30 ~23:10 — ordem humana via sessão Devin da ONDA-035: "Pare por lá". Retomar exige nova ordem humana.)
- Encerramento: ENCERRADA com data e resumo. NUNCA apagar.
