# Decisão humana — PEND-135 consentimento opt-in do WhatsApp (2026-12-03)

- **Decisão:** LIGADO E BLOQUEANDO. Envios automatizados de WhatsApp (cadência, follow-up diário,
  fallbacks de voz) exigem `requireOptInConsent` e só saem para contatos com
  `Contact.customFields.whatsappOptIn` ativo.
- **Resposta literal do humano (Marcelo) em chat:** "Ligado (bloqueia)".
- **Ciência do impacto:** sem backfill, as automações de WhatsApp ficam paradas após o deploy até
  existirem consentimentos registrados. Envios manuais (`/send`) e réplicas humanas seguem a política
  vigente (opt-out + janela comercial).
- **Origem:** achado operacional do 09 na auditoria do LOTE 3 (integracao/lote-3 @ 7798138da4).
- **Próximo passo (handoff):** `.agents/handoffs/00-para-56-69-coleta-consentimento-whatsapp-20261203.md`.
- Registrado pelo Agente 00.
