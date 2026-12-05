De: 00 — Astra
Para: 14 — Bia (cópia: 07 — Íris, 90 — Hélio)
Onda: ONDA-044 (harvest)
Status: aberto
Prioridade: alto
Bloqueador-ref: B-06, B-13
Sprint destino: antes de qualquer publicação da ref preservacao/main-checkout-20261130

## Problema
scripts/create-user-marcelin-all-roles.ts (não rastreado no checkout principal; preservado em
preservacao/main-checkout-20261130 @ ad374e0cd1) contém dados pessoais reais. Não pode ser publicado
nem entrar em base de homologação/seed.

## Arquivo(s) envolvido(s)
- scripts/create-user-marcelin-all-roles.ts
- ref preservacao/main-checkout-20261130 (local, não publicada)

## Evidência
RELATORIO-044-HARVEST.md §d ("PII em script local"). Valores NÃO reproduzidos aqui.

## Alteração necessária
1. Decisão do 00 (vigente): a ref preservacao/main-checkout-20261130 é SOMENTE preservação local —
   PROIBIDO push/PR dela enquanto contiver o script.
2. 14: se o script tiver uso legítimo, criar versão sanitizada que leia e-mail/nome de variável de
   ambiente (sem valor default real) em branch própria; nunca commitar o original.
3. 07: confirmar base legal/retenção; 99: Gitleaks/PII no diff da versão sanitizada.

## Teste esperado
Varredura de PII no diff da nova versão = 0 achados; script falha fechado sem variáveis definidas.

## Contexto adicional
seed_users.ts com e-mails reais segue a mesma regra (classe D, decisão humana pendente).
