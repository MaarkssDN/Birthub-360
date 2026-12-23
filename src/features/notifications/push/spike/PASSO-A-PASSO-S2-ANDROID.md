# S2 — Chrome Android: passo a passo da homologação (Marcelo)

Decisão DEC-20261213-0001 opção A: homologar S2 agora, aparelho disponível,
sintético, R$ 0, sem produção. Tempo estimado: 10–15 min.
Você faz o clique físico; o Paco confere depois. Nada aqui usa dado real.

## Antes (Paco entrega)

1. Chave **pública** VAPID de teste (a privada fica fora do repo, com o Paco).
2. Esta página servida: `homologacao.html` + `homologacao-sw.js` (mesma pasta).

## Preparar o acesso seguro (obrigatório)

Push só assina em contexto seguro (HTTPS ou `localhost`). Endereço da rede
local (`http://192.168...`) **não** funciona. Rota R$ 0:

1. No PC, na pasta do spike: `python -m http.server 8000`
2. Conecte o Android por USB, depuração USB ligada.
3. No Chrome do PC: `chrome://inspect` → **Port forwarding** → adicione
   `8000` → `localhost:8000`, marque *Enable port forwarding*.
4. No Chrome do Android, abra `http://localhost:8000/homologacao.html`.
   A página deve mostrar “Contexto seguro: sim”. Se mostrar “NÃO”, pare e
   avise o Paco/00 — não adianta insistir.

## Assinar (consentimento explícito)

5. Ligue a flag `notifications.webPush` na página (nasce desligada).
6. Cole a chave pública de teste no campo indicado.
7. Toque **Consentir e assinar** e aceite a permissão de notificações.
   - Se negar sem querer: cadeado/ícone na barra de endereço → Permissões →
     Notificações → Permitir, e repita.
8. Copie a **assinatura** gerada e devolva ao Paco/00 pelo canal combinado.
   Não publique: é a URL-capability deste aparelho de teste.

## Testar com a aplicação fechada

9. Feche a aba e o Chrome no Android (remova dos recentes). Bloqueie a tela.
10. Avise “pronto” — o Paco envia o push sintético
    (“Birth Hub 360 — Você tem uma nova notificação.”).
11. Confira: tocou com a tela bloqueada? Quanto tempo levou (aprox.)?
    Toque na notificação e confira se abre o destino esperado.
12. Repita uma vez com o Chrome só em segundo plano, se quiser comparar.

## Registrar e devolver

13. Na página, seção S2: resultado (passou/falhou), latência aproximada em
    ms, observações (ex.: “tocou bloqueado”, “não tocou”, erro visto).
14. Marque os canais preservados (in-app/SSE, e-mail/WhatsApp sem mudança).
15. **Exportar registro (JSON)** e devolver ao Paco/00 junto com o relato.

## Se algo falhar

- Permissão negada, página sem contexto seguro, assinatura vazia ou toque
  que não chega em 2 min: registre como **falhou** com a observação exata e
  devolva — falha registrada vale tanto quanto sucesso nesta homologação.
- 404/410 no envio: assinatura morta; o Paco registra e você desassina na
  página (botão **Desassinar**) ao final, se quiser limpar o aparelho.

## O que o Paco confere depois

Status de aceite do push service, horário de envio × toque relatado
(latência), clique/destino, JSON consolidado (`consolidarRegistro.mjs`) e
aprovação independente da plataforma S2 — sem aprovar S1/S3/S4 junto.
