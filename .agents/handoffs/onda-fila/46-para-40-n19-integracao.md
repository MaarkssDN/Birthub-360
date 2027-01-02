De: 46 Sofia (Squad 40)
Para: 40 Ravi (Coordenador CRM & Receita)
Onda: reposição contínua (sempre 15)
Status: aberto
Prioridade: normal
Bloqueador-ref: nenhum
Sprint destino: fila de reposição
Dono da resposta: 40 Ravi
Dono do insumo: 46 Sofia
Base/HEAD e link de evidência: main 784370d7de1bf0747b3c1feb7a0ad96d20a2bf3f; PR draft da branch agente/46-fila
Última ação comprovada: núcleo + testes entregues EM VALIDAÇÃO
Próximo passo e previsão: CI do PR → G4 Silas 09 (§40) → merge Tess 94 (§21)

## Problema

N19 (P1) pedia forecast com cenários otimista/provável/pessimista e cobertura
de pipeline. Existiam o forecast ponderado único e a comparação com a meta,
sem dispersão nem cobertura.

## Arquivo(s) envolvido(s)

- `src/features/crm/forecast/forecastScenarios.ts` (novo)
- `src/features/crm/forecast/__tests__/forecastScenarios.test.ts` (novo, 7 testes)

## Evidência

Harness Node com as mesmas asserções: 6/6 verdes (evidência na worktree).
Vitest/tsc/lint do repo: NÃO EXECUTADOS localmente (sem node_modules) — CI do PR.

## Alteração necessária

Integração fora deste patch cirúrgico: tela/dashboard consumir
`buildForecastScenariosReport` (Squad 40/30), exibindo cenários, cobertura e
`assumptions` em pt-BR. Nenhuma probabilidade existente foi alterada.

## Teste esperado

Vitest novo verde no CI; tela mostrando os três cenários sem número fabricado
(§25) e estados loading/empty/error/stale.

## Contexto adicional

Modelo: provável = forecast ponderado existente; pessimista/otimista a
1 desvio-padrão (Bernoulli por deal, independência declarada), limitados a
[receita ganha, receita ganha + pipeline bruto]. Cobertura = pipeline bruto e
ponderado sobre a meta restante; null sem meta ou com meta já coberta.
