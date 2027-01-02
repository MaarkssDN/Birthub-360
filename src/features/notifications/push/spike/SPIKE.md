# Spike Web Push/VAPID — Agente 68 Paco (2026-12-13)

Autorização: Marcelo confirmou prosseguir neste clone local sintético R$ 0, sem
push/PR/merge; §15 `web-push@4.0.0` exata (MPL-2.0) só neste clone, branch
`agente/68-webpush-spike`, sem merge do package sem G4. Base: main `a3ae7131`.
Spec/matriz: `preparacao/68-push-spec.md` e `68-push-matriz-canal.md`.

## O que foi provado (sintético, local)

- Store em memória com consentimento explícito obrigatório, isolamento
  org+usuário, upsert/reamarre de endpoint, revogação do dono, logout revoga,
  broadcast só opt-in com teto, anti-SSRF por allowlist de push services.
- Dispatch com sender injetável: payload mínimo sem dado de cliente, deep-link
  interno, 404/410 revoga subscription morta, erro nunca lança.
- VAPID fail-closed sem env; chaves de teste geradas localmente (formato
  65/32 bytes), nunca commitadas; lib `web-push@4.0.0` carrega e
  `generateVAPIDKeys`/`setVapidDetails` funcionam (instalação isolada em /tmp).
- SW: todo push mostra notificação; clique só abre rota interna.
- Testes: 10/10 (vitest, config mínima do spike); tsc strict dos arquivos do
  spike OK. Lint/build/suíte completa do repo: NÃO EXECUTADOS (clone esparso
  sem node_modules próprio; prova é o CI se um dia virar PR).

## Cenários S1–S10

| Cenário | Resultado |
|---|---|
| S1 Chrome desktop app fechado | NÃO EXECUTADO (sem dispositivo/consentimento real) |
| S2 Chrome Android bloqueado | NÃO EXECUTADO |
| S3 Safari macOS | NÃO EXECUTADO |
| S4 iOS PWA instalada (+ negativo sem instalar) | NÃO EXECUTADO |
| S5 permissão/consentimento negado | OK (lógica, teste) |
| S6 revogação | OK (teste) |
| S7 subscription morta 410 | OK (teste com sender fake) |
| S8 isolamento org/usuário | OK (teste) |
| S9 logout revoga / novo dono | OK (teste) |
| S10 payload sem PII + latência fake | OK (teste; latência real NÃO MEDIDA) |

## Veredito do spike

Lógica e desenho validados localmente; **entrega real com app fechado não foi
provada** — falta S1–S4 em aparelho com consentimento real, que é o critério
de confirmação do canal na matriz. Próximo passo: homologação em dispositivo
(Marcelo/operador) ou implementação pela spec com G4 do Silas; este código de
spike não vira implementação final sem spec + G4. FCM segue depois, in-app/SSE
segue base.
