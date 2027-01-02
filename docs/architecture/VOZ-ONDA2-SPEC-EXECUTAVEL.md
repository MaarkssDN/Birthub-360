# Voz Onda 2 — Spec executável (Silero VAD → faster-whisper local → LiveKit no navegador)

- **Missão:** item 06/15 da fila Birthub-360 · `MSG-20261214-0006` · `DEC-20261214-0006`
- **Responsável:** 60 Aurora — Coordenador de Voz e Omnichannel (Squad 60)
- **Base:** `main @ 604368e5cab577d5831b2ed565a35be1f0af9072`
- **Branch:** `agente/60-voz-onda2-spec` · **Lock:** `birthub-360/voz-onda2-spec`
- **Estado:** spec + contrato executável do piloto. **Produção NO-GO.**
  Nada aqui liga voz em produção, disca número ou promete capacidade ao cliente.
- **Contrato executável:** `src/features/voice/onda2/voiceOnda2.contract.ts`
- **Teste sintético:** `tests/unit/features/voice/voiceOnda2.contract.test.ts`

## 1. Objetivo e não-objetivos

Objetivo: definir, de forma executável e auditável, o pipeline de voz no
navegador da Onda 2:

```text
microfone do navegador (opt-in)
  -> Silero VAD            (detecção de fala, local)
  -> faster-whisper local  (STT local, R$ 0, sem API paga)
  -> LiveKit/WebRTC        (só voz no navegador)
```

Não-objetivos desta onda, sem exceção:

- **Sem SIP, sem PSTN, sem 3CX, sem discador, sem número de telefone.**
  Telefonia é outra onda e outra decisão. A guarda anti-telefonia é
  código testado (`validateVoiceOnda2Config`), não só texto.
- Sem provedor pago de STT/VAD e sem custo incremental (teto R$ 0,00).
- Sem dado real no piloto: somente áudio/transcrição sintéticos.
- Sem reimplementar os componentes que já estão em PR (ver §3).
- Landing page e tela de login intocadas (governança do repositório).

## 2. Os 3 itens não verificados — identificação e fechamento

**Ressalva de identificação (honestidade de estado):** a fila manda
"fechar os 3 itens não verificados (verificar na fonte viva quais são)",
mas nenhum documento da `main @ 604368e5` enumera esses 3 itens de forma
inequívoca. Busca em `docs/`, `.agents/` (handoffs/reviews de voz) e
`src/features/voice|ai-voice` por "não verificado/unverified/Onda 2"
não retornou uma lista fechada. Portanto os itens abaixo são os
**candidatos identificados por eliminação** — são exatamente os três
elos do pipeline que hoje não estão verificados na main — e o
fechamento é por critério objetivo + teste, não por presunção. Se a
coordenação (Astra 00) tiver outra lista-fonte, ela substitui esta
seção e o G4 deve cobrar a troca.

| # | Item não verificado (candidato) | Evidência na fonte viva | Critério de fechamento nesta spec |
|---|---|---|---|
| 1 | **Silero VAD não existe na main** | Busca `silero` na main: 0 resultados. Só existe no PR #879 (draft, head `f2400826`, base `604368e5`) | Contrato exige `vadProvider === 'silero'`; integração só entra via PR #879 com G4 no head exato + CI verde (regra 007). Teste cobre recusa de provider alternativo |
| 2 | **faster-whisper local não integrado** | Na main só infra/docs (`docker-compose.services.yml:448-455`, serviço `faster-whisper`); implementação no PR #821 (draft, head `e22dbf44`, **base antiga `a1bfdcd1`**) e benchmark no PR #889 (draft, head `b0b14399`, base `604368e5`) | Contrato exige `sttProvider === 'faster-whisper-local'` e STT loopback-only; #821 precisa reaplicar sobre main viva antes de qualquer integração; números de latência/qualidade só valem os medidos no #889, nenhum número é inventado aqui |
| 3 | **LiveKit "só navegador, sem SIP/PSTN" não verificado** | A main já tem ponte SIP: `src/features/voice/sip-webrtc-bridge.service.ts` e tipos SIP em `src/features/voice/types.ts`; LiveKit aparece em 45 pontos e o serviço local roda em modo dev (handoffs squad-90) | Guarda executável: único transporte admitido é `browser-webrtc-livekit`; qualquer transporte contendo `sip/pstn/3cx/twilio/telefonia/phone/discador/dialer` é recusado em teste. A ponte SIP existente **não** é usada nem removida por esta spec |

Fechamento significa: critério escrito + guarda testável + caminho de
integração nomeado. Não significa "componente em produção": isso exige
merge dos PRs pela regra 007 e decisão G7 do Marcelo.

## 3. Mapa main × PRs (deduplicação)

| Componente | Main `604368e5` | PR aberto (draft) | Gap para a Onda 2 |
|---|---|---|---|
| Silero VAD | ausente | #879 Nando 61, head `f2400826`, base `604368e5`, 6 arquivos | G4 delta no head exato + CI verde; ligar atrás da flag desta spec |
| faster-whisper local | só serviço compose | #821 Lira 63, head `e22dbf44`, base antiga `a1bfdcd1`, 6 arquivos | **Reaplicar sobre main viva** (base defasada) + G4 + CI; sem isso não integra |
| Benchmark STT | ausente | #889 Lira 63, head `b0b14399`, base `604368e5`, 10 arquivos | Fonte única dos números de latência/qualidade; spec não fixa meta sem essa medição |
| Voice Hub (órfãos) | árvore atual | #876 Lena 65, head `d24c58f4`, base `604368e5`, 116 arquivos, deleções grandes | Fora do caminho crítico desta spec; não bloquear nem ser bloqueado por ela |
| LiveKit/WebRTC | tipos + ponte SIP + env `LIVEKIT_*` (`.env.example:388-391`) | — | Usar só o caminho navegador; ponte SIP fica fora e intocada |

## 4. Contrato do piloto

Implementado em `voiceOnda2.contract.ts` (módulo puro: sem rede, sem
modelo, sem segredo). Regras:

1. **Default-off + kill-switch.** `enabled=false` por padrão;
   `killSwitch=true` vence `enabled`. Sessão só é admitida com config
   válida, ligada e sem kill-switch (`admitVoiceOnda2Segment`).
2. **Providers fixos.** VAD `silero`, STT `faster-whisper-local`.
   Trocar provider é nova decisão, não configuração livre.
3. **Transporte único.** `browser-webrtc-livekit`. Guarda
   anti-SIP/PSTN por token proibido, testada com variantes
   (`sip`, `pstn`, `sip-webrtc-bridge`, `3cx`, `twilio-voice`,
   `browser-phone`).
4. **Loopback-only no piloto.** `livekitUrl` (`ws/wss`) e `sttUrl`
   (`http/https`) só em `localhost/127.0.0.1/::1`, sem credencial
   embutida na URL. Sair do loopback exige decisão nova (rede, custo,
   LGPD) — não é um ajuste de env.
5. **Formato de áudio.** Segmento mono, 16 kHz, até 30 s — formato
   comum de entrada do VAD/STT locais. Divergência é recusada, não
   convertida silenciosamente.
6. **Tenancy + opt-in + sintético.** Segmento sem `organizationId`,
   sem opt-in explícito ou com classificação diferente de `synthetic`
   é recusado. Dado real no piloto é proibido por contrato.
7. **Backpressure.** Fila de segmentos por sessão com teto
   (`maxQueuedSegments`, default 8, faixa 1–64). Fila cheia recusa o
   segmento (`reason: 'backpressure'`) em vez de acumular áudio em
   memória — responde ao achado P1 do parecer Silas ONDA-013
   ("STT streaming sem heartbeat/reconexão/backpressure",
   `.agents/reviews/09-silas-parecer-onda013-voz-omnichannel-20261128.md`).
8. **Timeouts com teto.** VAD/STT/LiveKit têm timeout próprio e a soma
   não passa de 5.000 ms no piloto. São **tetos de configuração a
   validar contra o benchmark #889**, não medições.
9. **Observabilidade sem conteúdo.** Evento de telemetria é allowlist
   (`event/sessionId/stage/status/durationMs/queuedSegments`).
   Transcrição, áudio e qualquer campo extra são descartados por
   construção e o teste prova que não vazam.

## 5. Falhas, rollback e operação do piloto

- **Falha de VAD/STT/LiveKit:** estágio retorna `timeout|error` na
  telemetria, sessão encerra sem retry automático de áudio (retry
  duplicaria transcrição); usuário pode iniciar nova sessão.
- **Heartbeat/reconexão:** fora do contrato puro; a integração deve
  implementar heartbeat da sessão LiveKit e reconexão com teto de
  tentativas, com teste próprio no PR de integração. Não declarar
  pronto sem esse teste (achado ONDA-013 segue aberto até lá).
- **Rollback:** desligar `enabled` ou acionar `killSwitch` para o
  piloto inteiro sem deploy de código; remover os dois arquivos desta
  spec não afeta nenhum caminho existente (nenhum caller em produção).
- **Custo:** modelos e serviços locais; nenhum provedor pago é
  chamado. Se um dia houver custo, é decisão G7 com comparação prévia.

## 6. LGPD e retenção

- Piloto só com dado sintético e opt-in; nenhum áudio real é gravado
  por esta spec e telemetria não carrega conteúdo.
- **Retenção de voz segue decisão pendente conhecida** (conflito
  90 dias × 7 anos já registrado na matriz de retenção e na frente
  item 12). Esta spec **não fixa prazo novo** nem cria rotina de
  expurgo; quando houver dado real, retenção/expurgo/DSR precisam da
  decisão do controlador antes da ligação.
- Sanitização de PII em transcrição e opt-out de canal são dos donos
  67/69 e não são substituídos por este contrato.

## 7. Critérios de aceite e handoff G4

Para o G4 do Silas 09 auditar nesta entrega:

1. Diff restrito a spec + contrato + teste, zero deleção vs main viva.
2. Guarda anti-SIP/PSTN, default-off/kill-switch, loopback, sintético/
   opt-in/tenancy, backpressure e telemetria sem conteúdo cobertos
   por teste sintético determinístico.
3. Ressalva dos 3 itens (§2) explícita — candidatos por eliminação,
   não lista-fonte inequívoca.
4. Nenhum número de latência/qualidade inventado; benchmark é o #889.
5. Testes executados declarados com saída real; não executado =
   NÃO EXECUTADO (gate não executado nunca é verde).

Depois do G4: correções se houver; Tess 94 publica reaplicado sobre a
main viva + G4 delta no head exato + CI verde no head exato
(skipped/neutral não é verde); merge só pela regra 007. Integração dos
componentes (#879, #821 reaplicado, #889) é frente própria, atrás
desta flag, com teste de heartbeat/reconexão.
