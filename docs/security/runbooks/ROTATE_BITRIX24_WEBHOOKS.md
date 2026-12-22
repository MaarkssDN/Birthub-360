# Runbook — Rotação dos webhooks de saída Bitrix24 (dois portais legados, `rest/450` e `rest/2486`)

## Status: ✅ Concluído (confirmado pelo dono do repositório, Sprint 01/Onda 13, 2026-08-18 — SEC-003)

Fase Final 0 (2026-08-16) reprovou por rotação não confirmada; uma confirmação informal registrada
em `final-fase-3.md` (2026-08-17) nunca foi formalmente reverificada/fechada no gate (ver
`.agents/completion/01-bloqueadores.md`). Nesta sprint, o dono do repositório confirmou
diretamente que os dois webhooks (portais `rest/450` e `rest/2486`) já foram rotacionados —
bloqueador fechado. Este runbook permanece como referência histórica para uma futura rotação.

**Atualização (2026-09-22):** o autoprovisionamento por marca descrito abaixo (`isAtlas`/detecção
de tenant por nome de organização, em `connections.ts`) foi removido — os dois tenants que essa
detecção servia não fazem mais parte do escopo do produto. `BIRTHHUB360_BITRIX24_WEBHOOK_URL` e seu
legado `BIRTHHUB360_BITRIX_WEBHOOK_URL` não são mais lidos por nenhum código; se ainda estiverem
setados no Render/`.env`, podem ser removidos com segurança. `BITRIX24_WEBHOOK_URL`/
`BITRIX_WEBHOOK_URL` continuam ativos como fallback genérico único ("Bitrix Principal", ver
`LeadUseCases.ts`). Os passos abaixo descrevem o procedimento como ele era no momento da rotação
original (2026-08-18) e continuam válidos para rotacionar a credencial de qualquer um dos dois
portais, caso ainda estejam em uso fora do código (ex.: `BitrixConnection` persistida no banco).

## Por que isso é bloqueador, e por que é diferente de rotacionar uma API key comum

No Bitrix24, um **webhook de entrada** ("входящий вебхук") é uma URL do tipo
`https://<portal>.bitrix24.com.br/rest/<user_id>/<token>/` — **a própria URL contém o
token de autenticação**. Não existe um "header separado" para revogar: quem tem a URL completa tem
acesso de leitura/escrita ao portal com as permissões do usuário técnico associado, ponto. Por
isso "rotacionar" aqui significa **desativar a URL antiga no Bitrix e emitir uma nova**, não trocar
uma chave ao lado de uma URL estável.

Dois webhooks distintos estiveram versionados em texto claro (`connections.ts`,
`useBitrixIntegration.ts`, `public/tools/extrator-bitrix.html` — este servido publicamente — e
`extrator_bitrix (1).html`), remediados no working tree pelo commit `40a99c31`, mas recuperáveis no
histórico do git:

**Atualização 2026-12-13 — Portal Comercial removido (S6 Safira 98, decisão de Marcelo):** a
ferramenta standalone `public/tools/portal-comercial/` (sucessora do `extrator-bitrix.html`), que
oferecia o botão opt-in "Salvar webhook neste navegador" gravando o webhook ofuscado por XOR
reversível em `localStorage` (`atlas-extrator-bitrix-webhook`), foi aposentada em 09/2026 e o
código não existe mais no repositório — verificado em 2026-12-13 (`public/tools/` contém só
social-selling; guarda de regressão em
`src/features/integrations/bitrix/service/__tests__/webhookSecretStorage.guard.test.ts`). Segredo
de webhook não fica em `localStorage`. Resta só o resíduo nos navegadores de quem usou o botão:
nenhum comando de servidor o alcança, então ao rotacionar avise os operadores para limpar a chave
`atlas-extrator-bitrix-webhook` do `localStorage` (DevTools → Application → Local Storage) —
**sem colar URL nova em ferramenta nenhuma**; a credencial válida vive só em `BitrixConnection`
(cifrada) ou no env allowlisted.

| Portal      | Env var                                                                                                                                   | URL exposta (padrão) |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `rest/450`  | `BITRIX24_WEBHOOK_URL` (ou legado `BITRIX_WEBHOOK_URL`)                                                                                   | `.../rest/450/…`     |
| `rest/2486` | `BIRTHHUB360_BITRIX24_WEBHOOK_URL` (ou legado `BIRTHHUB360_BITRIX_WEBHOOK_URL`) — não lida mais por nenhum código (ver atualização acima) | `.../rest/2486/…`    |

Essas URLs dão acesso à base de CRM do Bitrix com dado pessoal real de prospecção (nome, telefone,
e-mail, empresa) — trate como incidente de dado pessoal, não só como higiene de credencial (ver
seção "LGPD e tenancy" em `.agents/prompts/15-seguranca-aplicada.md`).

**Atenção de arquitetura antes de rotacionar:** além dessas duas URLs default (usadas como
fallback de conexão quando a organização não tem `BitrixConnection` própria salva no banco —
ver `src/features/integrations/bitrix/service/connections.ts`), organizações podem ter conexões
Bitrix individuais persistidas em `BitrixConnection.webhookUrl` (criadas via
`POST /connections` do módulo de Integrações). Rotacionar só a env var não invalida uma conexão
salva no banco com a URL antiga — os dois precisam ser tratados.

## Passo 1 — Levantar todas as URLs a rotacionar

Antes de mexer no portal, gere o inventário completo — não rotacione só a env var padrão.

```bash
# No worktree, com acesso ao banco de homologação/produção (via Agente 01 ou acesso já concedido):
# lista organizationId + label das conexões Bitrix salvas, sem expor a URL/segredo no terminal
# compartilhado — rode isso numa sessão privada, nunca cole a saída num ticket/chat.
psql "$DATABASE_URL" -c "SELECT id, \"organizationId\", label, \"inboundEventsEnabled\" FROM \"BitrixConnection\";"
```

Para cada linha retornada, mais as duas env vars (`BITRIX24_WEBHOOK_URL`,
`BIRTHHUB360_BITRIX24_WEBHOOK_URL`), você tem uma URL a rotacionar.

## Passo 2 — Gerar a nova URL no portal Bitrix24

Para **cada** portal (`rest/450` e `rest/2486` são portais Bitrix distintos):

1. Login no portal Bitrix24 (`https://<portal>.bitrix24.com.br`) com um usuário com permissão de
   administrador de aplicativos.
2. Vá em **Aplicativos → Webhooks** (ou **Developer resources → Other → Inbound webhook**, o nome
   varia por idioma/versão do portal).
3. Localize o webhook de entrada ativo (ex.: aquele terminando em `/rest/450/…` ou `/rest/2486/…`,
   conforme o portal desta rotação).
4. **Desative/exclua** esse webhook específico — isso invalida a URL antiga imediatamente,
   independente do que for feito nos passos seguintes.
5. Crie um **novo** webhook de entrada, com o mesmo escopo de permissões do anterior (confirme os
   escopos antes de salvar — CRM leads/deals leitura+escrita é o mínimo usado hoje pela integração;
   não amplie escopo "por segurança", isso viola minimização de dado da LGPD).
6. Copie a nova URL completa para um cofre de segredos — nunca para um arquivo do repositório,
   ticket, chat ou log.

Repita para o segundo portal.

## Passo 3 — Atualizar cada runtime e cada conexão persistida

### Env vars (Render)

1. Render → serviço do backend → **Environment**.
2. Se o portal rotacionado for `rest/450`: atualize `BITRIX24_WEBHOOK_URL` (ou o legado
   `BITRIX_WEBHOOK_URL`, se ainda setado) com a nova URL — este é o único par ainda lido pelo código
   (`LeadUseCases.ts`, fallback único "Bitrix Principal").
3. Se o portal rotacionado for `rest/2486`: `BIRTHHUB360_BITRIX24_WEBHOOK_URL`/
   `BIRTHHUB360_BITRIX_WEBHOOK_URL` não são mais lidas por nenhum código (ver atualização
   2026-09-22 no topo deste runbook) — a URL antiga pode simplesmente ser desativada no Bitrix
   (Passo 2.4) e a env var removida do Render, sem necessidade de setar uma nova.
4. Salvar dispara redeploy — confirme `Live` antes de seguir.

### Env vars (Vercel), se aplicável

Confirme se o frontend/edge consome essas env vars diretamente (hoje o uso conhecido é só
server-side via `connections.ts`, dentro de `server.ts`/Render). Se não houver consumidor no lado
Vercel, registre e pule.

### `.env` local

Cada agente/dev com ambiente local atualiza as duas variáveis a partir do cofre.

### Conexões persistidas em `BitrixConnection`

Para cada linha levantada no Passo 1 que **não** for a conexão default (ou seja, tem
`webhookUrl` próprio salvo no banco): atualize via a tela de Integrações do produto (fluxo normal
de edição de conexão), nunca via `UPDATE` direto no banco — o fluxo de edição já roda
`assertSafeExternalUrl` (`src/shared/security/urlGuard.ts`, guard de SSRF compartilhado — antes
vivia só em `Bitrix24Adapter.ts`)/`testWebhook` (ver `connections.ts`), que valida a nova URL antes de
persistir. Editar direto no banco pula essa validação.

## Passo 4 — Validar que a NOVA URL funciona

```bash
curl -sS -o /dev/null -w '%{http_code}\n' "<NOVA_URL>/profile"
```

- **200** com corpo JSON válido confirma que a nova URL autentica no portal.
- Rode também o teste de conexão nativo do produto: tela de Integrações → Bitrix → "Testar
  conexão" (usa a mesma função `testWebhook` citada acima) para cada organização afetada.

## Passo 5 — Confirmar que a URL ANTIGA foi invalidada

```bash
curl -sS -o /dev/null -w '%{http_code}\n' "<URL_ANTIGA_DO_HISTORICO_GIT>/profile"
```

- **401/403/404** (o Bitrix normalmente responde com erro de autenticação ou "not found" para
  webhook desativado) confirma que a URL antiga não funciona mais. ✅
- **200** significa que o Passo 2.4 (desativar/excluir o webhook antigo) não foi de fato aplicado
  no portal — volte lá antes de fechar este runbook. Isso é o caso mais provável de falha: como o
  Bitrix permite ter múltiplos webhooks de entrada ativos ao mesmo tempo, criar um novo sem
  desativar o antigo deixa **os dois** válidos.

Só recupere a URL antiga do histórico do git dentro de uma sessão privada, exclusivamente para
este teste — nunca cole em ticket/chat/log. Ver `DECIDE_GIT_HISTORY_REWRITE.md` para a decisão
sobre remover essas URLs do histórico definitivamente.

## Passo 6 — Limpar resíduo do Portal Comercial nos navegadores

A ferramenta foi aposentada e o "Salvar webhook" removido (S6, ver nota no topo). Se algum
operador comercial usou o botão no passado, avise-o para limpar a chave
`atlas-extrator-bitrix-webhook` do `localStorage` do navegador (DevTools → Application → Local
Storage) e **não** salvar a URL nova em ferramenta alguma. Isso não aparece em nenhum inventário
de banco/env, então depende de aviso manual; a rotação em si (Passos 2–5) é o que invalida o
valor residual.

## Passo 7 — Registrar a rotação

Atualize `.agents/completion/01-bloqueadores.md` (linha "Rotacionar os 2 webhooks Bitrix24") com
data, portais confirmados e se havia `BitrixConnection` adicional rotacionada além das env vars
default. Não inclua nenhuma URL, antiga ou nova, no registro.
