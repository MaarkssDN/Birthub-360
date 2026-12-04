# SQUAD AUD — Protocolo de Auditoria Independente

## 1. Entrada obrigatória do candidato

O squad só aceita candidato com pacote de entrega contendo:

- `mission_id` / `wave_id`;
- branch, worktree e **base SHA + HEAD SHA** exatos;
- escopo autorizado e lista de arquivos alterados (diff);
- owner/executor da entrega e declaração de que o auditor não participou;
- preflight de isolamento (worktree exclusiva, dependências mutáveis
  isoladas, env/portas/banco/processos/logs separados, lease com TTL);
- critérios de aceite item a item;
- logs, comandos e exit codes reais dos testes executados pelo executor.

Candidato sem SHA ou sem evidência mínima → `BLOQUEADO` na entrada, sem
despacho de células.

## 2. Preflight do auditor (antes de qualquer célula executar)

O coordenador do squad comprova, com evidência:

- [ ] Identidade do auditor e ausência de participação na implementação.
- [ ] SHA do candidato confere com o HEAD auditado; candidato imutável.
- [ ] Escopo e ownership conferem com `.agents/MATRIZ_PROPRIEDADE.md`.
- [ ] Ambiente de auditoria isolado (worktree própria do auditor ou
      checkout limpo no SHA; sem `node_modules` compartilhado mutável).
- [ ] Gates obrigatórios do escopo identificados (matriz de gates).
- [ ] Critérios de aceite e reteste definidos.

## 3. Execução por células

1. Coordenador classifica o risco do candidato e seleciona as células
   obrigatórias (ver `01-MATRIZ-CELULAS.md` §3).
2. Despacha cada célula com o pacote de entrada + checklist específico
   da célula (institucionalizado do pacote `AUD-NN`).
3. Cada célula executa somente leitura/análise/testes em sandbox;
   registra evidência em `.agents/audits/squad-auditoria/AUD-NN/`.
4. Findings usam o formato: `ID, severidade (P0/P1/P2), path/linha,
   reprodução, impacto, correção recomendada, critério de reteste`.
5. AUD-10 consolida: valida independência e SHA de cada evidência,
   reconcilia findings/gaps/waivers e emite veredito único.

## 4. Vereditos e roteamento

| Veredito AUD-10 | Destino |
|:---|:---|
| `APROVADO NO ESCOPO` | Squad GIT (Squad de Integração e Operações Git) com o parecer + SHA |
| `REPROVADO` | Agente 00 (Astra) → missão residual de correção → novo candidato → reauditoria |
| `BLOQUEADO` | Agente 00 (Astra) + Orquestrador Humano se depender de decisão externa |

## 5. Fluxo de rejeição e reauditoria

1. Auditor emite findings; **não** devolve ao integrador para correção
   informal.
2. Astra define missão residual com ownership e novo preflight.
3. Executor corrige em ambiente exclusivo.
4. **Novo HEAD invalida o parecer anterior** — o auditor reexecuta os
   gates afetados e os obrigatórios.
5. Somente nova aprovação no escopo segue ao Squad GIT.
6. Se o Squad GIT detectar SHA alterado, conflito ou falha de gate,
   devolve à coordenação e à reauditoria — nunca corrige por conta.

## 6. Regras de evidência

- Nenhum teste é aprovado sem comando, exit code, log e SHA.
- Aprovação não se transfere para novo SHA.
- Falhas pré-existentes são identificadas e **não** anunciadas como gate
  verde.
- Waivers exigem autorização explícita do Orquestrador Humano, com
  prazo e escopo registrados no parecer.
- O parecer declara explicitamente o que **NÃO** foi executado.

## 7. Templates

- Parecer por célula: `templates/PARECER_CELULA.md`
- Parecer final independente: `templates/PARECER_INDEPENDENTE.md`
  (espelha `.agents/templates/PARECER_REVIEW.md` + campos do pacote)
