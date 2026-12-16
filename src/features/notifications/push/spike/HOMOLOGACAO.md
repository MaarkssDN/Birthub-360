# Homologação Web Push — como o Marcelo executa (S1/S2 agora, S3/S4 depois)

Deliberação 2026-12-13: opção A, homologação progressiva. S1 Chrome Desktop e
S2 Chrome Android imediatos; S3 Safari macOS e S4 iOS depois (iOS relevante).
Sem FCM/APNs, sem custo, sintético, sem push/PR/merge/deploy. Aprovação
independente por plataforma; in-app/SSE e demais canais preservados.

## Antes de começar

1. O Paco/00 fornece a **chave pública VAPID de teste** na hora do teste. A
   privada fica fora do repo (custódia Marcelo+Safira na adoção; no spike, só
   p/ enviar o toque sintético). Não cole chave privada em lugar nenhum.
2. Página: `homologacao.html` + `homologacao-sw.js` nesta pasta. Push exige
   contexto seguro (HTTPS ou `localhost`).

## S1 — Chrome Desktop

1. Na pasta do spike, sirva localmente (ex.: `python -m http.server 8000`) e
   abra `http://localhost:8000/homologacao.html` no Chrome.
2. Ligue a flag, cole a chave pública, clique **Consentir e assinar** e aceite
   a permissão. Copie a assinatura e devolva ao Paco/00 (não publique: é
   URL-capability do aparelho de teste).
3. Feche a aba; o Paco envia o push sintético. Confirme o toque, clique e
   confira o destino. Repita com o Chrome fechado.
4. Registre resultado/latência na página e exporte o JSON p/ o Paco/00.

## S2 — Chrome Android

1. Endereço da rede local (`http://192.168...`) **não** assina (sem contexto
   seguro). Rotas R$ 0: cabo USB + `chrome://inspect` → *Port forwarding*
   (localhost do PC → aparelho), abrindo `http://localhost:8000/homologacao.html`
   no Chrome do Android; ou endereço HTTPS autorizado numa etapa futura
   (deploy não está autorizado agora).
2. Mesmos passos do S1; depois feche o Chrome, bloqueie a tela e confirme o
   toque com a aplicação fechada.
3. Registre e exporte como no S1.

## S3/S4 — depois

Safari macOS e iOS PWA instalada (Tela de Início, iOS 16.4+) ficam marcados
“não executado” nesta rodada, sem bloquear S1/S2. iOS segue relevante p/ a
decisão final do canal.

## Registro e aprovação

- A página guarda o registro no aparelho (localStorage) e exporta JSON com
  resultado, latência, observações, aprovação por plataforma e conferência dos
  demais canais.
- Plataforma só aprova com resultado “passou” nela mesma; pendente/não
  executado nunca conta como aprovado.
- Com S1/S2 registrados, o Paco consolida e devolve ao Marcelo via 00;
  implementação final continua dependendo de spec + G4, e merge do package
  `web-push` só com G4.

## Ponta a ponta — passo exato do Marcelo e conferência do Paco

1. **Paco (antes):** gera o par de teste fora do repo
   (`node sendTestPush.mjs --gen-keys /caminho/fora-do-repo/vapid-test.json`)
   e entrega só a chave **pública** ao Marcelo via 00.
2. **Marcelo (S1):** abre a página em `http://localhost:8000/homologacao.html`,
   liga a flag, cola a pública, clica **Consentir e assinar**, aceita a
   permissão, copia a assinatura e devolve ao Paco/00. Depois fecha a aba
   (2ª rodada: fecha o Chrome) e aguarda o toque; clica na notificação e
   confere o destino. Registra resultado/latência e exporta o JSON.
3. **Marcelo (S2):** mesmo fluxo no Android via port forwarding USB
   (`chrome://inspect`); depois fecha o Chrome e bloqueia a tela.
4. **Paco (depois):** grava a assinatura fora do repo, valida com
   `--dry-run`, envia com `sendTestPush.mjs` (payload genérico, endpoint só
   por hash no log) e confere: status de aceite do push service, horário de
   envio × toque relatado (latência), clique/destino, registro exportado por
   plataforma e demais canais preservados. 404/410 = assinatura morta,
   registrar e desassinar. Aprovação continua independente por plataforma;
   S3/S4 não bloqueiam S1/S2.

## Consolidação do registro exportado

Depois do clique físico, o Paco consolida o JSON exportado da página com
`node consolidarRegistro.mjs <registro.json>`: valida aprovação independente
por plataforma, aponta inconsistência (aprovada sem "passou"), confere canais
preservados e diz se S1/S2 já estão decidíveis (S3/S4 não bloqueiam).
