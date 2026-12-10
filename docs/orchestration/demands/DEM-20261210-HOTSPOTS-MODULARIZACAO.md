# DEM-20261210-HOTSPOTS-MODULARIZACAO — Modularizar os 4 hotspots vindos do redesign #705

- Status: PLANEJADA
- Prioridade: normal
- Responsável principal: Agente 00 (Astra) da sessão Muse/Marks (coordenação e execução); donos de domínio: 36 (Léo) e 41 (Cadu)
- Agentes participantes: 00, 36, 41, 40, 01, 05, 34, 94, 09
- Dependências: PR #567 (`integracao/consolidacao-final`) — este PR só é mergeado depois dele
- Bloqueios: nenhum

## 1. Objetivo e escopo

Reduzir a menos de 1000 linhas os 4 arquivos com exceção temporária em
`docs/architecture/HOTSPOT_EXCEPTIONS.md` (prazo 2027-01-31), por refatoração **mecânica**, sem mudança visual
nem de comportamento. Fora de escopo: qualquer alteração no #567, em `main`, em outros arquivos além dos 4 e dos
módulos novos extraídos deles, e qualquer mudança de design, de props públicas ou de rotas.

| Arquivo                                                      | Linhas na base | Dono (AGENTS.md §15)             |
| ------------------------------------------------------------ | -------------- | -------------------------------- |
| `src/features/crm/components/LeadDetailDrawer.tsx`           | 1057           | 41 (Cadu), coordenação 40 (Ravi) |
| `src/features/landing/components/pillars/PillarRegistry.tsx` | 1402           | 36 (Léo)                         |
| `src/features/landing/pages/Landing360.tsx`                  | 3182           | 36 (Léo)                         |
| `src/features/landing/pages/Landing360Impeccable.tsx`        | 1020           | 36 (Léo)                         |

Base: commit `a0a2d57defa8efc096c95bd45fb42a528402a1f2` (ponta do #567 em 2026-12-10). A ponta do #567 ainda
avança (baselines visuais e docs, sem tocar nestes 4 arquivos): fazer rebase sem conflito esperado. Em
`Landing360.tsx` o #567 só alterou 14 linhas de imports de CSS (movidos para `src/styles/page-accents/`).

## 2. Critérios de aceite e qualidade (PROTOCOLO_QUALIDADE_E_ACEITE.md)

### 2.1 Obrigatórios (bloqueadores de conclusão)

1. Cada um dos 4 arquivos fica abaixo de 1000 linhas; o original vira barrel/composição fina e os imports existentes continuam válidos.
2. Nenhuma mudança visual ou de comportamento: **nenhum PNG de baseline regenerado**; `Visual Regression` sem diff atribuível à refatoração.
3. `npx tsc --noEmit`, `npm run lint`, `npm run format:check`, `npm run test:architecture` (inclui `check:hotspots`) e `npm run test:unit` verdes.
4. E2E verdes: `landing-modular.spec.ts`, `landing-regeneration-v4.spec.ts`, `lead-card-workflow.spec.ts`, `leads-crud.spec.ts`, `accessibility.spec.ts`, `visual.spec.ts`.
5. `dependency-cruiser` respeitado: sem import cruzado entre features; imports de IA só pela fachada `src/lib/ai/gateway.ts`.
6. Exceções dos arquivos que ficarem abaixo de 1000 linhas removidas de `docs/architecture/HOTSPOT_EXCEPTIONS.md`.
7. Parecer APROVADO do Agente 09 (Silas) na revisão exata do PR, e ordem expressa do Marcelo para o merge (AGENTS.md §40).

### 2.2 Opcionais

- Testes unitários dos módulos extraídos, sem alterar comportamento.

### 2.3 Decisões humanas

- Merge do PR (Marcelo). Nenhuma decisão de design está em jogo: se a refatoração exigir mudar aparência, parar e consultar.

### 2.4 Bloqueios reais

- Nenhum no momento.

## 3. Designação de agentes

- **00 (sessão Muse):** coordena a missão, mantém esta ficha e o diário, despacha os demais.
- **36 (Léo):** executa e responde por `PillarRegistry.tsx`, `Landing360.tsx`, `Landing360Impeccable.tsx`.
- **41 (Cadu), sob 40 (Ravi):** executa e responde por `LeadDetailDrawer.tsx`.
- **01 (Ória):** QA e aceite — confere os critérios 2.1 antes da revisão.
- **05 (Luma):** E2E e regressão visual — roda os specs do critério 4 e confirma ausência de diff visual.
- **34 (Ari):** acessibilidade — confirma `accessibility.spec.ts` sem violações novas.
- **94 (Tess):** operações Git/CI no PR (abrir draft, rebase, acompanhar CI); não regenera baselines.
- **09 (Silas):** auditoria independente no SHA exato; nunca o autor aprova a própria entrega.
  Handoff de propriedade: como os arquivos são de 36 e 41, registrar handoff em `.agents/handoffs/` (um por dono)
  **ao abrir o PR**, citando esta ficha e o Marcelo como autorizador. Não adicionar handoff nesta branch sem rodar `.agents/handoffs/verify-handoffs-checklist.cjs`, que assume o inventário atual.

## 4. Prompt da missão para o Agente 00 do Muse

Você é o Agente 00 — Astra. Leia AGENTS.md, docs/orchestration/PROTOCOLO.md e docs/orchestration/PROTOCOLO_QUALIDADE_E_ACEITE.md antes de planejar.

Missão: executar esta demanda. Trabalhe só nesta branch (`agente/modularizacao-hotspots-705`, worktree próprio), aberta a partir de `a0a2d57d`. Não toque no PR #567, em `integracao/consolidacao-final` nem em `main`; não force-push; sem segredos em commits/logs.

1. Plano: para cada arquivo, mapear blocos coesos (subcomponentes, hooks, constantes, dados estáticos) e propor a extração antes de editar; delegue a 36 (landing) e a 41 (LeadDetailDrawer) conforme a seção 3.
2. Execução mecânica: mover código sem alterar JSX/estilos/props/ordem de render; manter o arquivo original como barrel/composição; nenhuma abstração nova sem uso.
3. Verificação progressiva a cada arquivo: `npx tsc --noEmit`, `npm run lint`, `npm run format:check`, `npm run test:architecture`, testes unitários da área e os specs E2E do critério 4 (`npx vite build`; `npx dotenv-cli -e .env.test -- npx playwright test <specs> --trace off --workers=2 --retries=0`, com Postgres 5434 e Redis ativos).
4. Prova de não regressão visual: nenhum PNG novo ou alterado no diff; se `visual.spec.ts` acusar diff, a extração está errada — corrigir, não regenerar.
5. Remover as exceções resolvidas de `HOTSPOT_EXCEPTIONS.md`.
6. Abrir PR **draft** contra a branch do #567 (ou `main` após o merge dele), registrar os handoffs a 36 e 41, solicitar parecer do Agente 09 no SHA exato e aguardar a ordem do Marcelo para merge.
7. Entregar relatório no formato do AGENTS.md §31, com linhas antes/depois por arquivo, módulos criados e comandos com saída real. Nunca declarar teste aprovado sem execução (§30).

## 5. Checklist de execução

- [ ] 1. Pré-requisitos e fontes verificadas
- [ ] 2. Critérios e plano acordados
- [ ] 3. Delegação realizada e confirmada (36, 41, 01, 05, 34, 94)
- [ ] 4. Execução mecânica concluída (4 arquivos)
- [ ] 5. Testes executados e comprovados
- [ ] 6. Correções aplicadas e revalidadas
- [ ] 7. Revisão independente (Agente 09) submetida
- [ ] 8. Parecer APROVADO emitido
- [ ] 9. INDEX e diários atualizados

## 6. Registro

- 2026-12-10: Marcelo autorizou criar a missão em paralelo ao #567, em branch própria, para o Agente 00 do Muse com os agentes acima.
