De: 00 — Astra (achado W1 do 09 — Silas, parecer 09-parecer-ONDA-025-main-ca8662b-20261202.md)
Para: 44 — Lola (cópia: 69 — Eli, 56 — Luna)
Onda: pós-ONDA-025
Status: resolvido (aguarda ciência do dono)
Prioridade: alto
Bloqueador-ref: — (compliance de canal, PEND-116)
Sprint destino: próxima onda de correção

## Problema
A trava de janela comercial do WhatsApp (`SendWhatsAppMessageContext.enforceBusinessWindow`, ONDA-022/P1-01b)
existe e está testada, mas nenhum caller de produção passa `enforceBusinessWindow: true`. Envios
automatizados (cadência, follow-up diário) podem sair fora de 09:00–18:00 seg–sex do destinatário.

## Arquivo(s) envolvido(s)
- src/lib/queue/whatsappCommand.queue.ts (contrato)
- src/features/integrations/whatsapp/whatsapp.service.ts (trava)
- callers automatizados da cadência / follow-up (a localizar pelo 44)

## Evidência
Parecer 09 sobre integracao/onda-025-main @ ca8662b68a (ressalva W1, pré-existente).

## Alteração necessária
Ligar `enforceBusinessWindow: true` nos envios automatizados (cadência e follow-up), mantendo desligado em
réplica humana, envio manual da rota `/send` e follow-up pós-chamada humana.

## Teste esperado
Teste por caller automatizado provando que a flag é propagada até o worker; envio manual continua sem trava.
Parecer 09.

## Resolução (2026-12-02)
- enforceBusinessWindow: true ligado em CadenceDispatchers.ts e followUp.worker.ts (commit 8bc9acb9c4, ONDA-025); regra em src/shared/domain/businessWindow.ts.
- Parecer 09: .agents/reviews/09-parecer-ONDA-025-fixes-024f208-20261202.md (APROVADO COM RESSALVAS). 44 Lola, 69 Eli e 56 Luna: tomar ciência e confirmar.
