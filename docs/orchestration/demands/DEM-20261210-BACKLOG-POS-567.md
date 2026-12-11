# DEM-20261210-BACKLOG-POS-567 — Pendências identificadas durante o #567, fora do seu escopo

- Status: PLANEJADA
- Prioridade: normal
- Responsável principal: Agente 00 (Astra), que distribui por dono
- Agentes participantes: conforme a tabela
- Dependências: PR #567 mergeado em `main` (`ceca45a4`)
- Bloqueios: itens marcados "decisão humana"

## 1. Objetivo e escopo

Registrar em um só lugar as pendências que apareceram durante o #567 e que não pertencem a ele (AGENTS.md §33:
problema fora do escopo → handoff/demanda, nunca edição oportunista). Os itens abaixo foram levantados em sessão; a
descrição e o dono são propostas do Agente 00 e precisam de confirmação do dono antes da execução.

## 2. Itens

| #   | Item                                                                                                 | Dono sugerido                                       | Observação                                                                                                  |
| --- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 1   | Modularização dos 4 hotspots do #705 (>1000 linhas)                                                  | 36 (Léo), 41 (Cadu)                                 | Concluído no PR #724 (mergeado em main, commit 3ca0d2ec) (missão do Muse, `DEM-20261210-HOTSPOTS-MODULARIZACAO`); exceções vencem em 2027-01-31. |
| 2   | Título da página some na topbar a 1280 px (o h1 colapsa; o `PageTitleCard` no main continua visível) | 31 (Noa) / autoria do #705                          | Efeito colateral do redesign #705; observação de design, não corrigida.                                     |
| 3   | `/team`: reset de senha de si mesmo e auto-rebaixamento                                              | 96 (Nera), 97 (Rocco)                               | Verificar se é defeito real antes de corrigir.                                                              |
| 4   | `whatsappCommand.queue.ts` lança `Error` genérico                                                    | 23 (Pina)                                           | Arquivo de `src/lib/queue/**` (dono 23).                                                                    |
| 5   | Spec do Postman desatualizada em relação a `docs/openapi.yaml`                                       | 21 (Zara)                                           |                                                                                                             |
| 6   | Higiene de versão: `.nvmrc`/`engines`/README ainda em Node 20 enquanto o CI usa 22                   | 00 (exige aprovação do 00 para `package.json`, §15) |                                                                                                             |
| 7   | Defeito do `fourEyes` 49/50 e gate ADMIN-only de FI                                                  | a definir (Squad 20/90)                             | Defeito real de texto em produção, pré-existente, severidade baixa (R-G5 do parecer do Silas, Onda 6): `fourEyes.service.test.ts` 49/50 — o executor (`payableReversal.executor.ts:78`) formata valores com `(cents/100).toFixed(2)`, exibindo "R$ 400.00" no resumo de auditoria onde o pt-BR exige "R$ 400,00" (mesmo padrão na mensagem de erro do arquivo); correção com o dono (F5.5/F4.3) ou Onda 7. Gate FI ADMIN-only (D-F6.2-1): divergência front × backend, inalterado; **decisão humana** do Marcelo pendente.                          |
| 8   | Atualizar o PR #709 com a `main`                                                                     | 00                                                  | **Só por ordem do Marcelo**: muda o SHA e invalida 5 pareceres do Silas.                                    |
| 9   | PRs soltos #706, #707, #708, #715 e #702                                                             | Marcelo                                             | **Decisão humana**; não tocados.                                                                            |
| 10  | Calibração do gate do SonarCloud                                                                     | 00                                                  | Ficha própria: `DEM-20261209-SONAR-GATE`.                                                                   |
| 11  | Triagem do Schemathesis ST201/ST202/ST103                                                            | 21 (Zara)                                           | Ficha própria: `DEM-20261210-SCHEMATHESIS-TRIAGEM`.                                                         |
| 12  | Opcionais dos pareceres do Silas                                                                     | vários                                              | Ficha própria: `DEM-20261210-PARECER09-OPCIONAIS`.                                                          |

## 3. Critérios de aceite

1. Cada item recebe dono confirmado e, se aplicável, handoff em `.agents/handoffs/`.
2. Itens "decisão humana" ficam isolados e não são classificados como defeito.
3. Nenhum item é executado sem missão com critério de sucesso verificável (AGENTS.md §11).

## 4. Registro

- 2026-12-10: demanda aberta pelo Agente 00 após o merge do #567, a pedido do Marcelo ("registrar as demandas pós-merge").
