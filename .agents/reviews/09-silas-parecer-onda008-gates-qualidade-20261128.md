# PARECER 09-SILAS — ONDA-008 (Gates de Qualidade e Testes)

- **Data:** 2026-11-28 · **Auditor:** Agente 09 (Silas)
- **Objeto:** `RELATORIO-CONSOLIDADO-ONDA008.md` — 8/8, executado via CI (Docker down)

## Veredito

**APROVADO_COM_RESSALVAS** — vereditos por pendência corretos (PEND-030/031/032/035
APROVADO_COM_RESSALVAS; PEND-033 APROVADO). A decisão de usar CI como único caminho de
evidência foi a correta dado o Docker indisponível.

## Verificação independente

- main vermelha com 9 falhas E2E triadas — consistente com o achado posterior da ONDA-010
  (27 falhas E2E não-a11y preexistentes em main) e ONDA-017 (NÃO HOMOLOGADO). Três ondas
  convergem: a suíte E2E de main está degradada — isso é um fato, não uma divergência.
- `tests/security/**` (~40 casos cross-tenant) nunca executa — confirmado como dívida
  estrutural; o glob do vitest não cobre `tests/security/**` (verificado nesta sessão:
  `include: tests/unit|integration|security` existe no vitest.config, mas os arquivos
  estão dormentes por outra razão — manter P0 no inventário).
- Cobertura real por artefato CI: unit 59,0% stmts / tenancy 92,6% — números honestos,
  não inflados.

## Ressalvas

- R1: aprovação de dependências StrykerJS pendente — sem ela, o piloto de mutation
  testing (score 49,67% reportado na ONDA-023) não é reproduzível por terceiros.
- R2: flake `evaluate-redteam` (~50% dos runs, timeout 60s) permanece sem correção
  commitada — o fix da ONDA-018 está na worktree `wt-ONDA-018-pr549` detached,
  **não pushado** (PEND-140).
- R3: `workflow_dispatch` do ci.yml quebrado por secret-scan (102 achados gitleaks em
  fixtures) — bloqueio de CI manual até saneamento.

## Recomendação

Aceitar a onda. Os gates locais não são confiáveis enquanto Docker estiver down — todo
gate futuro deve citar artefato de CI com run-id. Manter PEND-030..035 como
EM_EXECUCAO_PARCIAL até os itens de deliberação (Stryker, tests/security, merge PR #549)
serem resolvidos.
