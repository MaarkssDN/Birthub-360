De: 00 — Astra
Para: 56 — Luna (cópia: 69 — Eli, 07 — Íris, 44 — Lola)
Onda: pós-consolidação
Status: aberto
Prioridade: alto
Bloqueador-ref: B-13 (LGPD) / continuidade operacional
Sprint destino: antes do deploy de produção

## Problema
Decisão humana de 03/12: o consentimento opt-in do WhatsApp (PEND-135) entra LIGADO e BLOQUEANDO.
`customFields.whatsappOptIn` é novo e não tem dados: após o deploy, cadência/follow-up/fallback de voz
não enviarão WhatsApp a ninguém até haver consentimentos.

## Alteração necessária
1. Fluxo de coleta de consentimento com evidência (data, canal, texto aceito) — ex.: mensagem inicial
   de opt-in, formulário/landing, importação com prova documental.
2. Tela/indicador no CRM mostrando quem tem opt-in e contagem por organização.
3. Nenhum backfill automático "presumindo" consentimento (LGPD: consentimento precisa ser inequívoco).
4. Runbook de ativação para a operação comercial (o que muda no dia do deploy).

## Teste esperado
Coleta registra evidência auditável; revogação (STOP) remove o opt-in; envio automatizado sem opt-in
continua bloqueado; parecer 09 + revisão 07 (base legal).
