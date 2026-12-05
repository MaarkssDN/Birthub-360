# Handoff — 96 (Nera) → 98 (Safira): defesa em profundidade — exigir https em BETTER_AUTH_URL no boot de produção

```
De: 96 — Nera (Autenticação, Sessões e OAuth)
Para: 98 — Safira (Gestão de Segredos e Rotação de Chaves) / dono de src/config/env.ts
Onda: 4 (missão POS3-96-SESSIONS-COOKIES)
Status: aberto — sugestão complementar, NÃO bloqueante
Prioridade: baixa
```

## Contexto

O handoff da Onda 3 (`96-para-00-cookie-secure-producao.md`) apontava que `env.ts` valida
`BETTER_AUTH_URL` em produção apenas contra `localhost`/`127.0.0.1`, sem exigir scheme `https`.

**A falha de segurança já foi corrigida no lado do emissor:** `src/lib/auth.ts` agora usa
`resolveSecureCookies()` (`src/lib/auth/secureCookies.ts`), que em `NODE_ENV=production`
emite cookies `Secure` por default, desligável só com `SECURE_COOKIES=false` explícito.
Portanto `BETTER_AUTH_URL=http://dominio-publico` não gera mais cookie de sessão sem `Secure`.

## Sugestão complementar (ownership do 98 — `src/config/env.ts`)

Como defesa em profundidade e fail-fast de configuração, quando `NODE_ENV=production` e
`BETTER_AUTH_URL` estiver definido, exigir `startsWith('https://')` no bloco de validação de
produção (`env.ts` ~linhas 408-454), mesmo padrão já usado para `BETTER_AUTH_SECRET` e
`ALLOW_DEV_AUTH_BYPASS`. Isso transforma uma má configuração de cookie em erro de boot óbvio,
em vez de depender só do default seguro do emissor.

Cuidados: `BETTER_AUTH_URL` é opcional no schema — a regra deve aplicar-se apenas quando a var
estiver definida (ou definir se deve ser obrigatória em prod — decisão do 98/coordenador).
Deploys internos http-only legítimos continuariam precisando de escape explícito.

## Não é bloqueante

A correção do cookie já está aplicada e testada unitariamente por mim; este handoff é
endurecimento opcional de configuração.
