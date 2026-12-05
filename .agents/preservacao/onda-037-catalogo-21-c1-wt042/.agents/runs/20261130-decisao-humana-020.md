# DECISÃO HUMANA — ONDA-020 · gate de segurança (30/11/2026 2026-11-30 19:08)

- Decisor: orquestrador humano, nesta sessão ("Então eu aprovo"), depois da explicação do gate (scripts/ci/security-gate.mjs) e do fail-open corrigido.
- Registro: Agente 00.
- (1) EXCEÇÃO DE RUNTIME APROVADA para o parecer 09 sobre `523799c55d` (autor 94-Tess e auditor 09-Silas, ambos em Claude Code), condição do parecer `.agents/reviews/` da ONDA-020. Com isso o parecer fica APROVADO sem condição.
- (2) REF AUTORIZADA para a ONDA-036: `chore/onda-020-security-suite-failopen` @ `523799c55dde7a3aa4559b44a184c32b6b8f4341`. A publicação segue as regras da 036: Gitleaks limpo e PII verificados pela 94-Tess no momento do push; PR contra a branch de integração; sem merge.
- Ainda pendente do humano: branch de integração; decisão sobre a base 2f7feeaa2c; demais refs.

## Complemento — 2026-11-30 19:08 ("Sim para tudo")
- Branch de integração: `integracao/candidata-consolidada-20261129`.
- Base `2f7feeaa2c` (11 commits locais) AUTORIZADA a ir para o origin, antes das demais refs.
- Refs autorizadas para push + PR (ONDA-036), cada uma com parecer do 09 no SHA: 003 `32a3b99ff7` (≡ 018, publicação única), base LeadUseCases `90eec7a5a7`, 020 `523799c55d`, 021 `99b28068eb`, 023 `465f2af6d6`, PEND-171 `054003993a` (com ressalvas).
- Fora: 022 (sem parecer), 037 (congelada). Sem merge; Gitleaks e PII conferidos no push pela 94-Tess.
- Prompt preenchido: C:/Users/Marcelo/Desktop/HOMOLOGACAO-BIRTHUB-360-20261130/04-ONDA-036-PUBLICACAO.txt
