# Evolution API 2.3.8 — pré-condições de produção e ensaio local sintético

**Origem:** ressalvas R1, R3, R4 e R5 do G4 do Silas (`09-silas-g4-evolution.md`, PR #768, Agente 56).
**Base deste documento:** `46732aaf` (`agente/56-evolution-adapter`).
**Natureza:** registro de pré-condições. Este documento **não** ativa nada: `WHATSAPP_TRANSPORT`
continua com default `baileys` e produção segue NO-GO para a Evolution. Ligar a flag em qualquer
ambiente real, segredo/cofre, número de WhatsApp e risco jurídico são decisão do Marcelo.

## 1. Webhook público por desenho (R3)

O webhook `POST /api/whatsapp/evolution/webhook` é montado **antes** do mount autenticado
(`src/bootstrap/routes.ts:230`), sem sessão de usuário. A única barreira é o segredo compartilhado
no header `x-evolution-webhook-secret`. Estado atual (provado por código + teste):

| Garantia | Código | Teste (`src/features/integrations/whatsapp/__tests__/whatsapp.evolution-webhook.test.ts`) |
| --- | --- | --- |
| Falha fechada sem segredo no servidor (503, nada escrito) | `whatsapp.routes.ts:327-330` | "sem segredo configurado no servidor = 503 e nada é escrito" |
| Segredo errado/ausente = 401 | `whatsapp.routes.ts:331-334` | "segredo errado/ausente = 401 e nada é escrito" |
| Comparação em tempo constante (`timingSafeEqual` sobre SHA-256 dos dois lados) | `whatsapp.routes.ts:1`, `293-301` | coberto pelos casos 401/200 acima |
| Tenant resolvido da instância `bh-<organizationId>` e validado contra organização existente antes de escrever | `whatsapp.routes.ts:348-362` | "instância fora do padrão bh-<org> = 400 sem escrita"; "tenant inexistente = 404 e nada é escrito" |

**Pré-condições de produção (não deste lote):**

- [ ] **Segredo forte no cofre**: `EVOLUTION_WEBHOOK_SECRET` (e `EVOLUTION_API_KEY`) gerados com
      entropia alta (≥ 32 bytes aleatórios), guardados no cofre de segredos — nunca no repositório
      nem no `.env.example` (que só tem placeholder `change-this-…`). Custódia: **Marcelo**.
- [ ] **Rotação** periódica e em incidente, seguindo `docs/security/SECRET_ROTATION_POLICY.md`.
      **Nota R1b:** após rotacionar `EVOLUTION_WEBHOOK_SECRET`, é preciso **reconectar a instância
      de cada organização** (fluxo de connect/init, que reaplica o webhook via `setWebhook`
      idempotente em `src/lib/integrations/whatsapp/evolution.client.ts`). Sem isso, a Evolution
      segue enviando o header antigo, o webhook responde 401 e a entrada (inclusive STOP/opt-out)
      para de chegar.
- [ ] **Restringir origem à rede interna**: o webhook só deve ser alcançável a partir da rede interna
      do container da Evolution (proxy/WAF/security group negando a rota a partir da internet), como
      defesa em profundidade além do segredo.

## 2. Redis compartilhado (R4) — revisão obrigatória antes de produção

O default de `EVOLUTION_REDIS_URI` reutiliza o Redis do Birthub no **banco lógico 6** com prefixo:

- `docker-compose.services.yml:511` — `CACHE_REDIS_URI: ${EVOLUTION_REDIS_URI:-redis://redis:6379/6}`
- `docker-compose.services.yml:512` — `CACHE_REDIS_PREFIX_KEY: evolution`
- `.env.example:354` — `EVOLUTION_REDIS_URI=redis://redis:6379/6`

Isolamento aceitável para ensaio local. **Antes de produção, revisar obrigatoriamente:** instância
Redis própria ou ACL/usuário dedicado (banco lógico não isola credencial, memória, `FLUSHALL` nem
política de eviction), e credencial no cofre.

**Achado de leitura (não corrigido, só registrado):** o Redis do Birthub sobe com
`--requirepass ${REDIS_PASSWORD:-prospector_redis_pass}` (`docker-compose.yml:14`), mas o default
`redis://redis:6379/6` não leva senha. No ensaio do item 4, conferir se a Evolution autentica no
Redis; se não, o `.env` local precisa de `EVOLUTION_REDIS_URI=redis://:<senha>@redis:6379/6`.
O default não foi alterado por não haver container para provar a correção.

## 3. Licença (R5)

A Evolution API 2.3.8 é Apache-2.0 **com condições adicionais** (LICENSE da tag, blob
`0764bd0b134085de6dda199dc32d8dd49c748b8e`):

- **Aviso de uso na UI admin — entregue:** `src/features/integrations/whatsapp/components/EvolutionUsageNotice.tsx`,
  renderizado em `src/features/integrations/components/Integrations.tsx:331`; teste
  `src/features/integrations/whatsapp/components/__tests__/EvolutionUsageNotice.test.tsx` (texto exato).
- **Logo/copyright do console (Manager):** o Manager/frontend **não sobe** neste lote. Se um dia subir,
  o logo e o copyright da Evolution no console **não podem ser removidos nem alterados**. Remover
  exige licença comercial — decisão jurídica/custo do Marcelo.

## 4. Ensaio local sintético (R1) — roteiro, NÃO EXECUTADO até aqui

Pré-condição de qualquer uso real. Tudo em loopback, dados sintéticos, **sem número real de WhatsApp**.

1. `.env` local com segredos sintéticos (`openssl rand -hex 32`) para `EVOLUTION_API_KEY` e
   `EVOLUTION_WEBHOOK_SECRET`; `WHATSAPP_TRANSPORT=evolution` **só nesse ambiente local**.
2. Criar o banco da `EVOLUTION_DATABASE_URL` no Postgres local (a Evolution roda as migrations no
   schema, mas não cria o banco): usuário `evolution` + `CREATE DATABASE evolution_db OWNER evolution;`.
3. Subir só as dependências e a Evolution: `docker compose -f docker-compose.yml -f docker-compose.postgres-local.yml -f docker-compose.services.yml up -d postgres redis evolution-api`.
   Evidência esperada: logs de migrations aplicadas no schema `evolution_api`; `curl -s http://127.0.0.1:8080/ -H "apikey: <chave>"` responde; porta só em `127.0.0.1`.
4. Conferir isolamento: `redis-cli -a <senha> -n 6 --scan --pattern 'evolution*'` mostra chaves só no banco 6.
5. Webhook ponta a ponta **sem WhatsApp**: com a app rodando em `127.0.0.1:3005`, enviar POST sintético
   para `/api/whatsapp/evolution/webhook` (instância `bh-<org sintética>`) e conferir 503 sem segredo
   no servidor, 401 com segredo errado, 404 com org inexistente e 200 com org sintética.
6. Criar a instância via connect da app e conferir na Evolution que o webhook ficou com a URL e o
   header configurados (`GET /webhook/find/bh-<org>`).
7. **QR/conexão real: NÃO EXECUTAR** sem decisão do Marcelo (exige número de WhatsApp; risco de
   banimento/ToS permanece, pois é Baileys por baixo).

A cobertura automatizada atual (supertest + mocks de Prisma/persistência) prova o contrato HTTP do
webhook, **não** prova container, migrations, Redis, nem o caminho Evolution → Birthub em rede.
