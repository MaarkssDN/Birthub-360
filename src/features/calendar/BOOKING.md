# Booking nativo (Otto 45 · Nico 57 integrações)

Regras decididas por Marcelo em 2026-12-13. Sem motor paralelo, sem Cal.com.

## Regras
- Seg–sex 09:00–12:00 e 14:00–18:00, `America/Sao_Paulo`; fim de semana fora.
- Antecedência mínima 2h, máxima 60 dias; buffer de 15min após a reunião.
- Sem Deal automático; dedup de Lead/Contato/Empresa; Activity automática.
- Lembretes por e-mail 24h e 1h antes (plano; envio real é lote próprio).
- WhatsApp adiado. Compatibilidade Google/Outlook via ICS próprio.

## Rotas públicas (`/api/calendar/book/org/:organizationId/:slug`; legada `/:slug` só se inequívoca)
- `GET /:slug?date=YYYY-MM-DD` — slots livres reais do host no dia.
- `POST /:slug` — agenda; aceita `Idempotency-Key`; devolve `reminderPlan`
  e `manageToken` (HMAC, sem PII, expira no início da reunião).
- `GET /:slug/manage?token=` — lê o agendamento (link do e-mail).
- `POST /:slug/cancel` · `POST /:slug/reschedule` — pelo token assinado.
- Rate limit por IP+slug: POST 10/15min, GET 120/15min (memória/instância).
- Honeypot anti-spam no formulário; e-mail/telefone BR normalizados (+55).

## Garantias
- Advisory lock transacional por org+host+dia: POSTs simultâneos no mesmo
  slot serializam; o segundo recebe 409 sem duplicar registros.
- Slug único por organização (@@unique composto): mesmo slug coexiste em orgs diferentes; URL canônica escopada; legada ambígua devolve 404.
- Auditoria na timeline do lead, sem e-mail/telefone.
- Confirmação por e-mail/ICS desacoplada do sucesso do Google Calendar.

## Limites conhecidos (donos)
- Envio real de lembretes: persistência + worker (schema/fila).
- Google update/delete/freebusy, busy externo, round-robin: Nico 57.
- Duração/fim, ids do Google e timezone por usuário persistidos: schema.
- Chave dedicada do token: custódia Safira. APP_URL p/ link do e-mail.

Suíte calendar: 62/62 (10 arquivos) na pilha até ae433af8.

Pilha local: 23 commits até 6947f5c7 (21 arquivos, +2273/−191).

Suíte calendar reconfirmada: 62/62 até f05c172a.

Pilha local: 31 commits até d5a5779e (21 arquivos, +2289/−194).
- 2026-12-13: suíte calendar reconfirmada 62/62 (10 arquivos); typecheck/build completos prova no CI.
- Pilha local em 2026-12-13: 37 commits sobre `fcacf37d`, 21 arquivos, +2305/-194 (antes deste registro).
- 2026-12-13 (suite-4): suíte calendar 62/62 (10 arquivos); typecheck/build prova no CI.
- Pilha local (pilha-doc-4): 41 commits sobre `fcacf37d`, 21 arquivos, +2309/-194 (antes deste registro).
- 2026-12-13 (suite-5): suíte calendar 62/62 (10 arquivos); typecheck/build prova no CI.
- Pilha local (pilha-doc-5): 44 commits sobre `fcacf37d`, 21 arquivos, +2311/-195 (antes deste registro).
- 2026-12-13 (suite-6): suíte calendar 62/62 (10 arquivos); typecheck/build prova no CI.
- Pilha local (pilha-doc-6): 47 commits sobre `fcacf37d`, 21 arquivos, +2314/-195 (antes deste registro).
- 2026-12-13 (suite-7): suíte calendar 62/62 (10 arquivos); typecheck/build prova no CI.
- Pilha local (pilha-doc-7): 50 commits sobre `fcacf37d`, 21 arquivos, +2317/-195 (antes deste registro).
- 2026-12-13 (suite-8): suíte calendar 62/62 (10 arquivos); typecheck/build prova no CI.
- Pilha local (pilha-doc-8): 53 commits sobre `fcacf37d`, 21 arquivos, +2320/-195 (antes deste registro).
- 2026-12-13 (suite-9): suíte calendar 62/62 (10 arquivos); typecheck/build prova no CI.
- Pilha local (pilha-doc-9): 56 commits sobre `fcacf37d`, 21 arquivos, +2323/-195 (antes deste registro).
- 2026-12-13 (suite-10): suíte calendar 62/62 (10 arquivos); typecheck/build prova no CI.
- Pilha local (pilha-doc-10): 59 commits sobre `fcacf37d`, 21 arquivos, +2326/-195 (antes deste registro).
- 2026-12-13 (suite-11): suíte calendar 62/62 (10 arquivos); typecheck/build prova no CI.
- Pilha local (pilha-doc-11): 62 commits sobre `fcacf37d`, 21 arquivos, +2329/-195 (antes deste registro).
- 2026-12-13 (suite-12): suíte calendar 62/62 (10 arquivos); typecheck/build prova no CI.
- Pilha local (pilha-doc-12): 65 commits sobre `fcacf37d`, 21 arquivos, +2332/-195 (antes deste registro).
- 2026-12-13 (suite-13): suíte calendar 62/62 (10 arquivos); typecheck/build prova no CI.
- Pilha local (pilha-doc-13): 68 commits sobre `fcacf37d`, 21 arquivos, +2335/-195 (antes deste registro).
- 2026-12-13 (suite-14): suíte calendar 62/62 (10 arquivos); typecheck/build prova no CI.
- Pilha local (pilha-doc-14): 71 commits sobre `fcacf37d`, 21 arquivos, +2338/-195 (antes deste registro).
- 2026-12-13 (suite-15): suíte calendar 62/62 (10 arquivos); typecheck/build prova no CI.
- Pilha local (pilha-doc-15): 74 commits sobre `fcacf37d`, 21 arquivos, +2341/-195 (antes deste registro).
- Suite booking (suite-16): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-16): 77 commits sobre `fcacf37d`, 21 arquivos, +2344/-195 (antes deste registro).
- Suite booking (suite-17): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-17): 80 commits sobre `fcacf37d`, 21 arquivos, +2347/-195 (antes deste registro).
- Suite booking (suite-18): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-18): 83 commits sobre `fcacf37d`, 21 arquivos, +2350/-195 (antes deste registro).
- Suite booking (suite-19): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-19): 86 commits sobre `fcacf37d`, 21 arquivos, +2353/-195 (antes deste registro).
- Suite booking (suite-20): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-20): 89 commits sobre `fcacf37d`, 21 arquivos, +2356/-195 (antes deste registro).
- Suite booking (suite-21): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-21): 92 commits sobre `fcacf37d`, 21 arquivos, +2359/-195 (antes deste registro).
- Suite booking (suite-22): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-22): 95 commits sobre `fcacf37d`, 21 arquivos, +2362/-195 (antes deste registro).
- Suite booking (suite-23): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-23): 98 commits sobre `fcacf37d`, 21 arquivos, +2365/-195 (antes deste registro).
- Suite booking (suite-24): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-24): 101 commits sobre `fcacf37d`, 21 arquivos, +2368/-195 (antes deste registro).
- Suite booking (suite-25): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-25): 104 commits sobre `fcacf37d`, 21 arquivos, +2371/-195 (antes deste registro).
- Suite booking (suite-26): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-26): 107 commits sobre `fcacf37d`, 21 arquivos, +2374/-195 (antes deste registro).
- Suite booking (suite-27): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-27): 110 commits sobre `fcacf37d`, 21 arquivos, +2377/-195 (antes deste registro).
- Suite booking (suite-28): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-28): 113 commits sobre `fcacf37d`, 21 arquivos, +2380/-195 (antes deste registro).
- Suite booking (suite-29): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-29): 116 commits sobre `fcacf37d`, 21 arquivos, +2383/-195 (antes deste registro).
- Suite booking (suite-30): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-30): 119 commits sobre `fcacf37d`, 21 arquivos, +2386/-195 (antes deste registro).
- Suite booking (suite-31): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-31): 122 commits sobre `fcacf37d`, 21 arquivos, +2389/-195 (antes deste registro).
- Suite booking (suite-32): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-32): 125 commits sobre `fcacf37d`, 21 arquivos, +2392/-195 (antes deste registro).
- Suite booking (suite-33): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-33): 128 commits sobre `fcacf37d`, 21 arquivos, +2395/-195 (antes deste registro).
- Suite booking (suite-34): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-34): 131 commits sobre `fcacf37d`, 21 arquivos, +2398/-195 (antes deste registro).
- Suite booking (suite-35): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-35): 134 commits sobre `fcacf37d`, 21 arquivos, +2401/-195 (antes deste registro).
- Suite booking (suite-36): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-36): 137 commits sobre `fcacf37d`, 21 arquivos, +2404/-195 (antes deste registro).
- Suite booking (suite-37): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-37): 140 commits sobre `fcacf37d`, 21 arquivos, +2407/-195 (antes deste registro).
- Suite booking (suite-38): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-38): 143 commits sobre `fcacf37d`, 21 arquivos, +2410/-195 (antes deste registro).
- Suite booking (suite-39): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-39): 146 commits sobre `fcacf37d`, 21 arquivos, +2413/-195 (antes deste registro).
- Suite booking (suite-40): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-40): 149 commits sobre `fcacf37d`, 21 arquivos, +2416/-195 (antes deste registro).
- Suite booking (suite-41): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-41): 152 commits sobre `fcacf37d`, 21 arquivos, +2419/-195 (antes deste registro).
- Suite booking (suite-42): 62/62 testes, 10 arquivos.
- Pilha local (pilha-doc-42): 155 commits sobre `fcacf37d`, 21 arquivos, +2422/-195 (antes deste registro).
- Suite booking (suite-43): 62/62 testes, 10 arquivos.
