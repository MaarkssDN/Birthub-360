# HANDOFF 00 → 99-VITO (APPSEC) — REVISÃO WAIVERS TRIVY UM A UM (PEND-178)

De: Agente 00 (Astra) · Para: 99-Vito (AppSec/SAST) · Data: 2026-11-30
Natureza: execução de decisão humana D-LOTE-07 — PEND-178 saiu de BLOQUEADO para EM_EXECUCAO_PARCIAL.

## Decisão humana (30/11)
37 waivers `.trivyignore.yaml` venceram hoje (`expired_at: 30/11/2026`) + divergência de governança (AUDIT_WAIVERS.md × YAML × allow-ghsas × baseline POS4×branch). **Revisar UM A UM**: renovar SÓ os que têm mitigação real, cada um com:
- justificativa individual;
- controle compensatório identificado;
- responsável nomeado;
- novo prazo explícito;
- **parecer do Agente 09** antes de renovar.

O que não se sustentar vira **P0 de correção** (não waiver). Sem prorrogação automática, sem mascarar falha.

## Escopo
- Fonte: `.trivyignore.yaml` (37 entradas) + `.github/` allow-ghsas + AUDIT_WAIVERS.md + baseline.
- Divergência POS4×branch: reconciliar qual baseline é canônico antes de renovar.
- Fail-closed iminente: sem waivers válidos o gate Trivy reprova — priorizar os que bloqueiam CI primeiro.

## Restrições
- Sem segredos/PII em evidências; sem merge/push (regime de onda — trabalhar em worktree própria com lock prévio).
- Registrar resultado por waiver em CSV (id, CVE/GHSA, decisão: RENOVAR/P0_CORRECAO, justificativa, compensatório, responsável, prazo, status parecer 09).
- Handoff de retorno ao Agente 00 com o CSV + resumo.
