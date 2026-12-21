# Booking nativo — pilha Otto (45) + Nico (57), estado para publicação

Base: `fcacf37d` · Branch local: `agente/57-booking-ics-lembretes`
(clone `birthub360-nico-booking-ics`) · Sem push/PR/merge até aqui.
Regra de produto: deliberação Marcelo 2026-12-13 (seg–sex 09–12/14–18
America/Sao_Paulo, antecedência 2h–60d, buffer 15min, lembretes e-mail
24h+1h, WhatsApp adiado, sem Deal automático na Fatia 1, R$ 0).

## Commits (todos com G4 do Silas APROVADO COM RESSALVAS)

| SHA | Entrega |
|---|---|
| `8efb2c27` | Otto Fatia 1: disponibilidade real, buffer, dedup, advisory lock, ICS desacoplado, plano de lembretes |
| `1b607319` | VALARM 24h/1h no ICS (Google/Outlook) |
| `ce29c7b7` | Google update/delete idempotente + ICS reschedule/cancel |
| `5d0bc754` | Busy Google via events.list + wiring DI |
| `27e5d271` | Token opaco HMAC do visitante (R7) |
| `ca3cae58` | mergeBusyIntervals interno+externo |
| `e6f053cc` | diffBookingReminderPlan (reagendar/cancelar) |
| `6a3d2120` | Idempotência pura do POST público (R7) |
| `5adc290c` | Token bucket puro p/ rate-limit (R7) |
| `3cbc1008` | Evento de auditoria puro sem PII (Fatia 5 prep) |
| `d8e0bfac` | Este documento + regressão da pilha 88/88 |
| `a2cadf64` | Registro da tentativa de tsc completo (OOM local) |
| `2458be1f` | Registro do tsc direcionado exit 0 |
| `e6151af0`–`26a815f5` | Registros leves: tabela, escopo, biome, varredura, 27/27, fsck, autoria |

## Prova local (2026-12-13)

- Suíte da pilha: 88/88 testes (9 arquivos: calendar + meetingInvite +
  google.service), dados sintéticos. Módulos puros reconfirmados
  2026-12-13: 27/27 (5 arquivos).
- Biome limpo nos arquivos alterados (reconfirmado 2026-12-13 nos 11
  arquivos .ts do diff; aviso pré-existente de versão de config).
- `tsc` direcionado (strict, skipLibCheck) nos módulos puros novos +
  meetingInvite: exit 0 em 2026-12-13. Não substitui o completo.
- `tsc` completo tentado localmente em 2026-12-13 (max-old-space 4096):
  processo morto por OOM na VM, sem resultado — NÃO é verde nem vermelho.
  Build não executado. Prova de ambos no CI do head exato após
  publicação (regra 007, Tess).

- Varredura do diff (2026-12-13): nenhum TODO/FIXME/console/debugger
  nas linhas adicionadas.

- Integridade do clone (2026-12-13): `git fsck` exit 0, árvore limpa,
  branch `agente/57-booking-ics-lembretes`.

- Autoria conferida (2026-12-13): 19 commits — 1 do Otto (45) +
  18 do Nico (57), sem autor estranho na pilha.

## Escopo do diff (base fcacf37d)

18 arquivos, +1687/−165 (22 commits no checkpoint 0d3c959b). Fora de `src/features/calendar/**`: somente
`google.service.ts` + teste (57), `meetingInvite.ts` + teste (ICS) e
`src/shared/di/setup.ts` (registro DI update/delete/busy). Nenhum schema,
nenhuma migration, nenhum package.json/lockfile.

## Wiring pendente (lotes próprios, nada ligado além da Fatia 1)

1. Rotas públicas cancel/reschedule com token (persistir nonce vigente em
   hash, segredo com custódia, rate-limit e idempotency-key aplicados).
2. Persistir `googleEventId`/`meetUrl`/`iCalUID`/sequence/duração no
   agendamento (schema — dono de schema decide; R1/R5).
3. Worker de lembretes por e-mail consumindo plano/diff (VALARM já cobre
   o cliente do visitante; e-mail agendado não é prometido).
4. Busy externo na disponibilidade só após decisão R2 (OAuth por usuário
   × conta da org); Outlook só via ICS (R8).
5. Auditoria gravada no mecanismo existente a partir de `booking-audit`.

> Checkpoint 2026-12-13: HEAD `74b38f5d`, árvore limpa; este documento
> com 68 linhas no checkpoint (sha256 registrado no recibo à Astra).

## Checklist de publicação (regra 007, Tess)

- [ ] Publicar branch e abrir PR rascunho no head exato com G4
- [ ] CI verde no head exato (tsc completo + build + suíte)
- [ ] Ressalvas do G4 registradas e distribuídas aos donos
- [ ] Merge só com CI verde fechado no head exato
- [ ] Produção segue NO-GO; wiring pendente em lotes próprios

## Riscos conhecidos na publicação

- Base `fcacf37d` pode ter divergido da main atual: rebase/conflito é
  trabalho da publicação, com G4 delta se o head mudar.
- tsc completo/build só provados no CI; falha lá volta como correção em
  lote próprio, sem mascarar gate.
- Módulos puros sem caller não alteram comportamento em runtime; só a
  Fatia 1 do Otto muda rota pública.

## Sugestão de PR (rascunho, regra 007)

Título: `feat(calendar): booking nativo Fatia 1 + integrações Google/ICS`

Corpo: disponibilidade real seg–sex 09–12/14–18 America/Sao_Paulo,
buffer 15min, dedup, advisory lock, ICS com VALARM 24h/1h, Google
update/delete/busy, módulos puros de token/idempotência/rate-limit/
auditoria sem caller. Gates locais: 88/88 testes, biome limpo, tsc
direcionado exit 0; tsc completo/build provados neste CI. G4 do Silas
APROVADO COM RESSALVAS em cada commit. Produção NO-GO.

> Estado 2026-12-13: pilha pronta para publicação regra 007; próximo
> passo é da Tess (publicar + CI) ou novo despacho da Astra. Sem wiring
> novo até decisão de schema/R2.

## Donos do wiring pendente (proposta p/ Astra confirmar)

- Rotas cancel/reschedule + token/rate/idempotency: Nico (57) com Otto (45)
- Schema ids Google/duração/timezone/nonce: dono de schema (01) decide
- Worker de lembretes: Otto (45) funcional, Nico (57) integração e-mail
- Busy externo: decisão R2 (Marcelo/Astra) antes de código
- Auditoria gravada: Nico (57) no mecanismo existente

## Aceite do wiring futuro (resumo)

- Cancelar/reagendar com token válido atualiza Google (mesmo id/Meet),
  envia ICS SEQUENCE+1 (CANCEL no cancelamento) e recalcula lembretes.
- Token inválido/expirado/rotacionado responde 404 sem vazar existência.
- POST repetido com mesma Idempotency-Key não duplica Activity.
- Rate-limit excedido responde 429 com Retry-After.
- Busy externo só entra após decisão R2 registrada.

## Decisões que voltam ao Marcelo/Astra

- R2: OAuth Google por usuário × conta da organização (busy/round-robin)
- Schema: onde persistir ids Google, duração/fim, timezone, nonce, sequence
- Deal automático e estágio (Fatia 4, com Ravi 40)
- Limites numéricos de rate-limit e TTL de idempotência
- Custódia do segredo do token do visitante

> Revisão do documento em 2026-12-13: 11 seções, 128 linhas antes desta
> nota; sem seção duplicada conhecida.

> Fechamento 2026-12-13: 31 commits com G4 até 23d23ab9; aguardando
> publicação regra 007 ou despacho com decisão de schema/R2.

## Índice de módulos novos

- `booking-availability.ts` — janelas, grade, busy, lembretes, diff
- `booking-token.ts` — token HMAC do visitante
- `booking-idempotency.ts` — chave/fingerprint/decisão do POST
- `booking-rate-limit.ts` — token bucket puro
- `booking-audit.ts` — evento de auditoria sem PII

## Referências

- Spec Otto §6 (ressalvas R1–R8 incorporadas) prevalece sobre as fatias
- Deliberação Marcelo 2026-12-13 03:06 (janela, buffer, lembretes, Deal)
- Pareceres G4 do Silas por commit (regra 007)

> Handoff 2026-12-13: quem publicar usa este documento como fonte;
> divergência entre documento e código resolve-se pelo código + G4.

> Verificação final 2026-12-13: árvore limpa em a2f456c1 antes desta nota.

> Encerramento dos lotes leves de documento em 2026-12-13; próximos
> lotes só com código/wiring ou decisão registrada.
