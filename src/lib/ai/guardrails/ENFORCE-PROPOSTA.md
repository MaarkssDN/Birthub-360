# Guardrails PII — números e proposta de critério/prazo de enforce

Agente 77 Gaia, 2026-12-13. **Proposta para decisão do Marcelo; enforce
NÃO ativado.** R$ 0, só dado sintético, produção NO-GO. Ressalva R1 do G4:
report-only não vira permanente por inércia — este documento põe critério
e prazo na mesa com os números coletados.

## Números coletados (sintético, com limite declarado)

| Fonte                                   | Medida                                    | Resultado                                       |
| --------------------------------------- | ----------------------------------------- | ----------------------------------------------- |
| Fase 1 Íris (`415a3438`, seed 20261213) | Recall Tier 1, 1.000 ocorrências/entidade | 1,000 nas 5; Wilson inferior 0,996              |
| Fase 1                                  | Vazamento Tier 1 / anti-encoding / FP     | 0 / 250-250 / 0 por 100 negativos               |
| Fase 1                                  | Review CEP/placa sem contexto             | 400/400 na banda, 0 ação automática             |
| Fase 1                                  | Latência doc. curto / 10.000 caracteres   | p95 0,040 ms / p95 0,77 ms                      |
| FP Gaia (`cc93ae09`, seed 20261213)     | 300 negativos duros                       | **0 FP acionável** fora da política pendente    |
| Shadow Gaia (`ba868ae6`, 3×150 docs)    | Divergência vs. legado                    | 122 agree / 28 p4Only / 0 legacyOnly por rodada |

Limite: dataset por templates superestima PERSON/ADDRESS por regra; nome
sem gatilho/caixa e dado sensível seguem sem detecção confiável. Número
sintético autoriza piloto controlado, não produção ampla.

## Critério proposto para ligar enforce no caminho piloto

Todos, no SHA exato que for ao piloto, com G4 do Silas e CI verde:

1. Critérios v2 da Fase 1 mantidos (recall Tier 1 ≥99% com Wilson ≥98%,
   vazamento ≤1%, anti-encoding 100%, FP ≤2/100 negativos, preservação
   ≥95%, latência p95 ≤100 ms até 2.000 caracteres).
2. FP acionável ≤2/100 no corpus de negativos duros (medido: 0/300) e
   banda de revisão sem ação automática para CEP/placa/RG sem contexto.
3. Shadow replay ≥3 rodadas com `legacyOnly = 0` em Tier 1 (medido: 0) —
   enforce não pode perder o que o legado já bloqueava.
4. Fail-closed real no piloto: análise falhou/timeout/acima do teto ⇒
   envio bloqueado, 0 envio não analisado, erro sem PII; rollback só por
   flag registrada, nunca fallback para enviar sem analisar.
5. Canário sintético no piloto com 0 vazamento Tier 1 antes de qualquer
   tráfego; expansão caminho a caminho, cada um com shadow curto.
6. Métricas só com contadores (R2 do G4): entidade, banda, divergência,
   latência — nunca texto, span ou valor.

## Prazo proposto (anti-inércia)

- Decisão do Marcelo sobre critério + preservação: **até 7 dias após o
  CI verde do PR deste lote** (publicação via Tess, empilha no #801).
- Se decidir GO: piloto em shadow sintético por 1 semana de rodadas
  diárias; enforce só no caminho piloto nomeado, com revisão dos números
  ao fim da semana antes de expandir.
- Se não decidir no prazo: report-only continua, mas a missão volta à
  fila com data nova registrada — não vira enforce por silêncio nem
  some da fila.

## Preservação proposta (decisão do Marcelo)

| Caso                                           | Proposta                                                                                                              | Motivo                                                     |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Organização e cidade genérica                  | Preservar                                                                                                             | Não é dado pessoal; redigir quebra contexto comercial      |
| E-mail genérico (`contato@`, placeholder)      | Preservar                                                                                                             | Sem pessoa identificável; hoje cai na banda de ação        |
| E-mail de pessoa nomeada                       | Redigir                                                                                                               | Dado pessoal direto                                        |
| Empresa após gatilho `cliente` (vira `PERSON`) | Corrigir detector antes do enforce: sufixos societários (`Ltda`, `Gerenciadora`, `Transportes` etc.) fora de `PERSON` | FP medido no corpus; correção é pré-condição, não política |
| Endereço comercial/filial com contexto público | Preservar                                                                                                             | Endereço de negócio; residencial segue redigindo           |
| Dado sensível (saúde/biometria)                | `block` no externo, `review` só interno                                                                               | Sem detecção confiável hoje; política, não detector        |
| CEP/placa sem contexto                         | Banda de revisão, sem ação                                                                                            | Já decidido e medido: 0 ação automática                    |

## O que falta antes do piloto (ordem)

1. Publicação em rascunho via Tess (regra 007) e CI verde no head exato.
2. Correção `PERSON`×empresa + preservação de e-mail genérico, se Marcelo
   aprovar a tabela acima, com G4 delta.
3. Marcelo nomeia caminho piloto (recomendação Íris: gateway de saída
   para provedor externo) e decide critério/prazo/preservação.
4. Lote de integração do piloto atrás de flag, shadow sintético, canário,
   enforce fail-closed — cada passo com G4 no SHA exato.

## Decisão e implementação do piloto (2026-12-13 10:19)

Marcelo aprovou shadow → enforce piloto controlado: critérios recall
Tier 1 ≥99%, vazamento de avaliação ≤1%, FP ≤2%, canário sintético 0%,
perda vs. legado 0%, fail-closed e shadow diário satisfatório por 7 dias.
Preservação aprovada conforme a tabela acima; sensível bloqueia externo;
dúvida restritiva. Piloto no gateway de saída para externos, isolado e
sintético, após 7 dias de shadow + CI verde; parecer até 7 dias após os
gates; produção só com decisão dele.

Implementado em `pii-enforce-pilot.ts`, desligado por padrão e sem
chamador de produção: exige flag, ambiente `synthetic-pilot`, base legal
registrada, 7 dias de shadow e CI verde declarado; bloqueia falha, teto,
sensível e banda de revisão. Ligar em tráfego real continua fora deste
lote e depende da sequência shadow diário → CI verde → parecer.

Limiares do enforce cobertos em teste nos valores exatos.
