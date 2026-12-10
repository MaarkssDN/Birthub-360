# DEM-20261209-SONAR-GATE — Calibrar o Quality Gate do SonarCloud (pós-merge do #567)

## Registro do Agente 00 — Astra

- Status: PLANEJADA (fora do #567; não bloqueia merge — SonarCloud não é check obrigatório nos rulesets `main-1`/`main-2`).
- Origem: no #567 o gate reprova em código novo (cobertura 69,9% < 80%; duplicação 9,4% > 3%). Decisão do Marcelo (2026-12-09): aceitar o vermelho como diferença de configuração, sem alterar o gate.
- Dono: Agente 00. Prazo: 2027-01-08.
- Escopo obrigatório:
  1. Definir "código novo" por versão/marco em vez de por PR (decisão de configuração do usuário — não alterar sem ordem).
  2. Contar a cobertura de testes de integração no relatório do Sonar.
  3. Reduzir a duplicação real apontada (lista por arquivo a extrair do painel do Sonar).
- Critério de aceite: gate verde na `main` pela nova definição, com evidência (painel + execução do CI); parecer do Agente 09.
