# Bitrix auth — inventário e spec de rotação segura (Agente 51, Bela)

- Demanda: `DEMANDAS-DESENHADAS.md` item 10 (2026-12-13, despacho via Astra 00).
- Branch do PR: `agente/51-bela-auth` (head `9f7f350f6b7cd0c73fddebeca2106ad9a7c3f57b`).
- Base original conferida: `a3ae71310f151d315f12bf78cb2b85b02208706d` (merge PR #811).
- **Revalidação MEFESTO (2026-12-19):** inventário reconferido contra a main viva
  `9ee439e1d75ebc75752d438a63c28ef9e0274a82` — achado central intacto: **sem OAuth e
  sem refresh-token Bitrix em produção** (grep só acerta o `@deprecated`
  `tokenRefreshLock.ts` e o comentário do callback Google em `connections.ts:24`);
  rota de import segue `POST /leads/import` com `importRoles`
  (ADMIN/GESTOR/CLOSER/SDR, `bitrix.routes.ts:52,264-266`), separada de
  `managementRoles` (ADMIN/GESTOR) das rotas de conexão; modal de importação segue
  selecionando a conexão (`selectedConnectionId`) e o defeito §2.5 persiste
  (`BitrixImportModal.tsx:214` usa `c.webhookUrl`, API devolve `portalDomain`).
  Linhas citadas abaixo foram atualizadas onde deslocaram; fatias A–D seguem
  propostas não executadas — nenhum endpoint/modal/auth implementado aqui.
- Clone isolado: `birthub360-bela-bitrix-auth`, branch `agente/51-bitrix-auth`,
  lock: Bela 51 (única editora desta árvore).
- Base conferida: `a3ae71310f151d315f12bf78cb2b85b02208706d` (merge PR #811).
- Fora de escopo (respeitado): gerar/rotacionar segredo real, push/PR/merge/deploy,
  dado real. Nenhum valor de segredo neste documento.
- Revisão pedida: Safira 98. G4: Silas 09 se virar código (regra 007).

## 1. Achado central: não há OAuth em produção

A autenticação Bitrix24 hoje é **webhook**, em duas direções independentes.
Não existe fluxo OAuth (authorize/token/refresh) em código de produção:

- `grep oauth|refresh_token|access_token|client_secret` em
  `src/features/integrations/bitrix/**` (sem testes) só acerta
  `service/tokenRefreshLock.ts` e um comentário em `service/connections.ts:24`
  (sobre `PUBLIC_BASE_URL`, callback do Google).
- `service/tokenRefreshLock.ts:1-6` está `@deprecated` (ONDA-034 T04, zero
  callers de produção, só `__tests__/tokenRefreshLock.test.ts`), mas o
  cabeçalho afirma que "o fluxo canônico de refresh de token OAuth Bitrix24
  vive em connections.ts/client.ts" — **isso é falso na base conferida e segue falso na main 9ee439e1**:
  vive em connections.ts/client.ts" — **isso é falso na base conferida**:
  nenhum dos dois contém refresh OAuth. Risco: leitor futuro assume renovação
  automática que não existe. Correção documental/código morto é fatia proposta
  (§4.4), não executada aqui.

## 2. Inventário (arquivo:linha, revalidado na main 9ee439e1)
## 2. Inventário (arquivo:linha, base a3ae7131)

### 2.1 Credencial de saída (Birthub → Bitrix): URL de webhook de entrada

A URL `https://<portal>.bitrix24.com.br/rest/<user_id>/<token>/` **é** a
credencial: quem tem a URL tem leitura/escrita no portal com as permissões do
usuário técnico (runbook `docs/security/runbooks/ROTATE_BITRIX24_WEBHOOKS.md`).

| Peça           | Onde                                                                 | Observação                                                                                                                                                                                                  |
| -------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Persistência   | `prisma/schema.prisma:2731` `BitrixConnection.webhookUrl`            | cifrada em repouso (ver §2.3)                                                                                                                                                                               |
| Criação        | `service/connections.ts:64` `connectBitrix`                          | `normalizeWebhookUrl` + `assertSafeExternalUrl` (SSRF) + `testWebhook` real antes de persistir; auditoria `INTEGRATION_CONNECTED` sem a URL                                                                 |
| Rota           | `bitrix.routes.ts:96-98` `POST /connect`                             | `managementRoles` = ADMIN/GESTOR (`bitrix.routes.ts:49`)                                                                                                                                                    |
| Listagem       | `service/connections.ts:36-62`, rota `bitrix.routes.ts:80`           | devolve só `portalDomain` (hostname) + `hasWebhookSecret`; **sem** `managementRoles` — qualquer papel autenticado do tenant lista hostnames                                                                 |
| Resolução      | `service/connectionResolver.ts`                                      | fail-closed multi-portal (explícito → evidência de sync → conexão única; ambíguo = 409)                                                                                                                     |
| Uso            | `service/client.ts:292` `safeFetch(\`${webhookUrl}${method}.json\`)` | pacing/circuit-breaker chaveados pela URL completa em memória (`client.ts:37,55-66,417-454`) — segredo vive como chave de Map no processo, não vai a log (grep de logger com webhookUrl/secret/token: zero) |
| Fila           | `bitrixWebhook.queue.ts:10`                                          | payload de job nunca carrega webhookUrl (não fica em claro no Redis)                                                                                                                                        |
| Fallback env   | `service/settings.ts:23-31`                                          | `BITRIX24_WEBHOOK_URL` só p/ orgs em `BITRIX24_WEBHOOK_URL_ORG_ALLOWLIST` (DEBT-0006); vazio = sem fallback                                                                                                 |
| Legado morto   | `.env.example:125-130`                                               | `BIRTHHUB360_BITRIX24_WEBHOOK_URL`/`BIRTHHUB360_BITRIX_WEBHOOK_URL`/`BITRIX_WEBHOOK_URL` não são lidas por código (runbook, atualização 2026-09-22) mas seguem no exemplo                                   |
| Setting legado | `intelligence/services/universalConnectors.catalog.ts:42`            | chave `bitrix_webhook_url` ainda catalogada; gravação antiga era texto puro (`universalConnectors.service.ts:182`) — conferir se restam linhas `Setting` com valor                                          |

### 2.2 Credencial de entrada (Bitrix → Birthub): segredo por conexão

| Peça        | Onde                                                   | Observação                                                                                                                                                                       |
| ----------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Geração     | `service/connections.ts:119` `regenerateWebhookSecret` | `randomBytes(32)` hex, devolvido em texto puro só na resposta; leituras seguintes só `hasWebhookSecret`                                                                          |
| Rota        | `bitrix.routes.ts:144-146`                             | ADMIN/GESTOR                                                                                                                                                                     |
| Ativação    | `service/connections.ts:141`                           | `inboundEventsEnabled` exige segredo prévio                                                                                                                                      |
| Verificação | `bitrix.webhook.ts:288-302`                            | 404 genérico se desativado/sem segredo; `safeEqual(application_token, webhookSecret)`; timestamp anti-replay antes (`bitrix.webhook.ts:268-276`) e fingerprint de entrega depois |
| Limite      | `bitrix.webhook.ts` (comentário do fingerprint)        | sem assinatura por requisição: `application_token` é fixo por conexão — vazou, vale até regenerar                                                                                |
| Peça | Onde | Observação |
|---|---|---|
| Persistência | `prisma/schema.prisma:2722` `BitrixConnection.webhookUrl` | cifrada em repouso (ver §2.3) |
| Criação | `service/connections.ts:65-91` `connectBitrix` | `normalizeWebhookUrl` + `assertSafeExternalUrl` (SSRF) + `testWebhook` real antes de persistir; auditoria `INTEGRATION_CONNECTED` sem a URL |
| Rota | `bitrix.routes.ts:96-98` `POST /connect` | `managementRoles` = ADMIN/GESTOR (`bitrix.routes.ts:49`) |
| Listagem | `service/connections.ts:39-63`, rota `bitrix.routes.ts:80` | devolve só `portalDomain` (hostname) + `hasWebhookSecret`; **sem** `managementRoles` — qualquer papel autenticado do tenant lista hostnames |
| Resolução | `service/connectionResolver.ts` | fail-closed multi-portal (explícito → evidência de sync → conexão única; ambíguo = 409) |
| Uso | `service/client.ts:292` `safeFetch(\`${webhookUrl}${method}.json\`)` | pacing/circuit-breaker chaveados pela URL completa em memória (`client.ts:37,55-66,417-454`) — segredo vive como chave de Map no processo, não vai a log (grep de logger com webhookUrl/secret/token: zero) |
| Fila | `bitrixWebhook.queue.ts:10` | payload de job nunca carrega webhookUrl (não fica em claro no Redis) |
| Fallback env | `service/settings.ts:23-31` | `BITRIX24_WEBHOOK_URL` só p/ orgs em `BITRIX24_WEBHOOK_URL_ORG_ALLOWLIST` (DEBT-0006); vazio = sem fallback |
| Legado morto | `.env.example:125-130` | `BIRTHHUB360_BITRIX24_WEBHOOK_URL`/`BIRTHHUB360_BITRIX_WEBHOOK_URL`/`BITRIX_WEBHOOK_URL` não são lidas por código (runbook, atualização 2026-09-22) mas seguem no exemplo |
| Setting legado | `intelligence/services/universalConnectors.catalog.ts:42` | chave `bitrix_webhook_url` ainda catalogada; gravação antiga era texto puro (`universalConnectors.service.ts:182`) — conferir se restam linhas `Setting` com valor |
| Peça | Onde | Observação |
|---|---|---|
| Geração | `service/connections.ts:118-140` `regenerateWebhookSecret` | `randomBytes(32)` hex, devolvido em texto puro só na resposta; leituras seguintes só `hasWebhookSecret` |
| Rota | `bitrix.routes.ts:144-146` | ADMIN/GESTOR |
| Ativação | `service/connections.ts:142-165` | `inboundEventsEnabled` exige segredo prévio |
| Verificação | `bitrix.webhook.ts:288-302` | 404 genérico se desativado/sem segredo; `safeEqual(application_token, webhookSecret)`; timestamp anti-replay antes (`bitrix.webhook.ts:268-276`) e fingerprint de entrega depois |
| Limite | `bitrix.webhook.ts` (comentário do fingerprint) | sem assinatura por requisição: `application_token` é fixo por conexão — vazou, vale até regenerar |

### 2.3 Cifra em repouso e rotação da chave mestra

- `src/lib/crypto/encryptedModelFields.ts:16`: `BitrixConnection: ['webhookUrl','webhookSecret']`.
- `src/lib/crypto/secretFields.ts`: AES-256-GCM, IV aleatório por valor,
  envelope `enc:v1:<keyId>:<iv>:<authTag>:<ciphertext>`, `keyId` = fingerprint
  SHA-256 (12 hex) da chave. Fail-closed em produção sem
  `CREDENTIALS_ENCRYPTION_KEY`; chave fixa de dev fora de produção (guardada).
- Grace period já desenhado: `CREDENTIALS_ENCRYPTION_KEY_PREVIOUS` mantém
  ciphertext antigo decriptável durante a rotação da chave mestra.
- Custódia da chave mestra é decisão de Marcelo (fora desta demanda; ver
  regra de segredos na memória do projeto).

### 2.4 Fora do inventário centralizado (risco conhecido)

- `public/tools/portal-comercial/` (ferramenta standalone): botão opt-in salvava
  webhook ofuscado por XOR reversível em `localStorage`
  (`atlas-extrator-bitrix-webhook`). **Resolvido (S6 Safira 98, decisão de
  Marcelo em 2026-12-13: remover):** a ferramenta foi aposentada em 09/2026 e
  o código não existe mais no repositório (verificado: `public/tools/` só tem
  social-selling), com guarda de regressão em
  `service/__tests__/webhookSecretStorage.guard.test.ts`. Resta o resíduo nos
  navegadores de quem usou o botão — nenhum comando de servidor alcança;
  limpeza manual da chave (runbook, passo 6), sem colar URL nova em
  ferramenta alguma.
- Histórico do git: dois webhooks legados (`rest/450`, `rest/2486`) já
  rotacionados e confirmados em 2026-08-18 (SEC-003, runbook); URLs antigas
  seguem recuperáveis no histórico — decisão de rewrite é separada
  (`DECIDE_GIT_HISTORY_REWRITE.md`, citado no runbook).

### 2.5 Defeito adjacente encontrado (não corrigido aqui)

- `bitrix.api.ts:3-9` tipa `BitrixConnectionItem.webhookUrl: string`, mas
  `GET /api/bitrix/connections` devolve `portalDomain` (sem `webhookUrl`).
  `crm/components/BitrixImportModal.tsx:214` faz `new URL(c.webhookUrl).hostname`
  → `TypeError` em runtime quando o modal lista conexões. Correção: tipo e
  modal passam a usar `portalDomain`. Dono sugerido: 51 com revisão 41 (Cadu,
  timeline/LeadDetailDrawer) ou dono do modal.

## 3. Riscos de segredo (sem expor valor)

1. **Rotação da URL de saída não tem caminho de produto.** Só existem
   `create`/`deleteMany`/`update(webhookSecret|inboundEventsEnabled)` sobre
   `BitrixConnection` (grep `bitrixConnection.(update|create|delete)`).
   Rotacionar hoje = desconectar + conectar de novo, o que **troca o
   `connectionId`**, perde `webhookSecret`/`inboundEventsEnabled`/
   `lastImportedAt` e quebra o vínculo de evidência em `BitrixSyncLog`
   usado pelo `connectionResolver`. O runbook manda "atualizar via tela de
   Integrações (fluxo normal de edição)" — esse fluxo **não existe** na base.
2. **Regeneração do segredo inbound é corte seco**: `regenerateWebhookSecret`
   substitui o valor na hora; até o admin colar o novo no Bitrix, todo evento
   de entrada cai em 401. Sem janela de graça (dual-secret).
3. **Segredo fixo inbound sem assinatura** (§2.2): replay mitigado por
   timestamp+fingerprint, mas token vazado autentica payload forjado dentro
   da janela de timestamp.
4. **URL completa como chave em memória** (pacing/circuit-breaker) e devolvida
   por `getConnectionWebhookUrl`/`resolveBitrixConnection*` a vários
   chamadores internos — superfície interna ampla; qualquer log futuro que
   inclua o objeto conexão vaza a credencial. Hoje grep de log está limpo.
5. **Fallback env + allowlist**: `BITRIX24_WEBHOOK_URL` é credencial de portal
   único compartilhada; allowlist errada = tenant sincronizando no portal
   alheio (risco já mitigado por DEBT-0006, depende de operação correta).
6. **localStorage XOR** do portal-comercial (§2.4): ~~credencial fora de
   inventário~~ — ferramenta aposentada e código removido (S6, 2026-12-13);
   risco residual é só a chave esquecida em navegador de operador, mitigada
   por limpeza manual + rotação que invalida o valor.
7. **Documentação enganosa** do `tokenRefreshLock.ts` (§1) e runbook citando
   fluxo de edição inexistente (§3.1): risco operacional em incidente.

## 4. Spec de rotação segura (fatias, sem executar rotação real)

### 4.1 Fatia A — Rotacionar URL de saída preservando a conexão (P1)

- Nova rota `POST /connections/:connectionId/rotate-webhook-url`
  (ADMIN/GESTOR, mesmo `managementRoles`), corpo `{ webhookUrl }`.
- Servidor: resolve conexão por `id+organizationId` (404 se de outro tenant),
  `normalizeWebhookUrl` + `assertSafeExternalUrl` + `testWebhook` na URL nova
  **antes** de persistir; só então `update({ webhookUrl })` no mesmo registro
  (preserva `connectionId`, segredo inbound, `lastImportedAt`, evidência de sync).
- Auditoria `UPDATE` com `afterState: { webhookUrlRotated: true, portalDomain }`
  — nunca a URL. Resposta: `{ id, portalDomain }`.
- Procedimento operacional (runbook atualizado): criar webhook novo no
  Bitrix → rotacionar pela rota → testar conexão → **desativar o webhook
  antigo no Bitrix** → confirmar 401/403/404 na URL antiga. Nessa ordem não há
  janela sem credencial válida nem duas URLs vivas além do necessário.
- Testes sintéticos: tenant errado 404; URL inválida/SSRF recusada sem
  persistir; `testWebhook` falhando não altera o registro; sucesso preserva
  `webhookSecret`/`inboundEventsEnabled`/`lastImportedAt`; auditoria sem segredo.

### 4.2 Fatia B — Grace period do segredo inbound (P2)

- Colunas novas (schema é do Pietro 11 / Vera 12 — handoff, não editar aqui):
  `webhookSecretPrevious` + `webhookSecretPreviousExpiresAt`.
- `regenerateWebhookSecret`: move atual → previous com expiração curta
  (proposta: 24 h, decisão Safira/Marcelo), gera novo, devolve novo uma vez.
- `bitrix.webhook.ts`: aceita `safeEqual` contra atual **ou** previous não
  expirado; loga (sem valor) quando o previous é usado, para saber quando o
  admin já trocou. Expiração limpa o previous (leitura trata expirado como
  ausente; purga oportunista no próximo regenerate).
- Testes sintéticos: previous válido dentro da janela; expirado 401; atual
  sempre válido; regenerar duas vezes descarta o previous mais antigo.

### 4.3 Fatia C — Higiene de inventário (P2, documental/config)

- Remover do `.env.example` as variáveis mortas (§2.1) ou marcá-las
  "legado, não lida"; conferir linhas `Setting.bitrix_webhook_url` restantes
  e expurgar com registro (sem imprimir valor).
- Atualizar runbook: trocar "fluxo normal de edição" pela Fatia A quando ela
  existir; até lá, declarar o procedimento real (desconectar+conectar e seus
  efeitos colaterais do §3.1).
- Portal-comercial: **feito (S6)** — Marcelo decidiu remover em 2026-12-13;
  código já ausente do repo, runbook atualizado e guarda de regressão criada.
  Resta aviso manual de limpeza da chave residual nos navegadores.

### 4.4 Fatia D — Código morto e tipo stale (P3)

- `tokenRefreshLock.ts`: remover arquivo + teste, ou corrigir o cabeçalho para
  dizer que não há refresh OAuth. Se um dia OAuth entrar, o desenho de lock
  (fail-closed sem Redis, double-check, skew 60 s) é reaproveitável — registrar
  no handoff antes de apagar.
- `bitrix.api.ts`/`BitrixImportModal.tsx`: `webhookUrl` → `portalDomain` (§2.5).

### 4.5 Se OAuth for adotado um dia (desenho, não compromisso)

- Tokens por conexão cifrados como os campos atuais (`encryptedModelFields`),
  refresh sob lock distribuído por `organizationId:connectionId` (desenho do
  `tokenRefreshLock.ts`), skew ≥ 60 s, fail-closed sem Redis, `invalid_grant`
  marca conexão como `reauth_required` sem apagar histórico, nunca logar token.
- Exige decisão de produto (app Bitrix, escopos, custódia de client_secret) —
  volta a Marcelo; nada aqui autoriza.

## 5. Gates e evidência

- Entrega desta demanda: este inventário + spec. **Nenhum código alterado.**
- Gates de código (tsc/lint/testes/build) **não executados**: não há mudança
  de código nesta entrega documental. Inventário lido na base `a3ae7131`;
  árvore completa materializada neste clone em 2026-12-13 após confirmação
  de Marcelo (clone local, sem push/PR/merge), com commit local do desenho.
- Próximo passo: revisão Safira 98; fatias A–D viram demandas próprias com
  clone/branch/lock e G4 do Silas 09 sobre o SHA exato antes de publicar.
