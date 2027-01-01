# Push mobile + deep links — o que exige credencial/serviço externo

Missão: FIX-PUSH-MOBILE-20261215 (Agente 84 — Pia, a partir de AUDIT-PUSH-MOBILE-20261215).
Este documento separa o que foi implementado localmente do que **não** pode ser
concluído sem credencial, conta externa, domínio ou dispositivo real. Nada aqui
afirma entrega de push sem validação em dispositivo.

**Atualização OP-005 (23/12/2026, decisão de Marcelo “OP-005 sai da simulação”):**
sender FCM HTTP v1 real do Paco 68 em `f0a6fde44d` (pilha dele); plugin
`@capacitor/push-notifications` v8, `POST_NOTIFICATIONS` + pedido runtime e
registro do aparelho (`src/features/notifications/pushRegistration.ts`, botão
no `PushDevicesPanel`, desregistro no logout) implementados localmente pela
Pia 84 sobre `f75578ce`. Continuam externos: `google-services.json` real
(fora do repo, ignorado em `android/.gitignore`), credencial do sender,
entitlement APNS e teste em Galaxy/dispositivo real.

## Implementado localmente (recorte seguro)

- Verdade de estado no dispatcher: `src/features/intelligence/tools/universalNotificationsTool.ts`
  — sem gateway/sem canal real, `delivered:false`, `queuedForMobileApp:false`,
  `success:false`/`partial:true`; alerta endereçado a usuário nunca vai para o
  webhook/tópico da organização; `userId`/`leadId` validados no tenant.
- Ping honesto: `src/features/intelligence/services/universalConnectors.service.ts`
  (`push_wearables`) — sem gateway não dispara; com gateway só cria pop-up in-app
  e declara que push não foi disparado.
- Registro de device token por tenant/usuário:
  `src/features/notifications/push/pushDevice.service.ts`,
  rotas `POST/GET/DELETE /api/notifications/push-devices`
  (`src/features/notifications/notification.routes.ts`),
  cliente `src/features/notifications/pushDevices.api.ts`,
  model `PushDeviceToken` em `prisma/schema.prisma` e migração
  `prisma/migrations/20261215183000_push_device_tokens/migration.sql`
  (token cifrado `enc:v1`, hash único global, RLS por tenant).
  Schema/migração são propriedade de Pietro 11/Vera 12/Nilo 13 — revisão deles é
  obrigatória antes de integrar; o client Prisma precisa ser regenerado.
- Plano de despacho individual sem provedor (`push/pushDispatch.ts`): estados
  `no_registered_devices`/`provider_not_configured`/`ready_to_dispatch`, dedup por
  tenant+usuário+notificação, TTL limitado, payload de lock screen sem conteúdo
  sensível por padrão e classificação de erro do provedor (poda/retry/fatal) para
  o sender futuro. O dispatcher distingue alvo sem aparelho de aparelho sem
  provedor (`registeredDeviceCount`). Retenção de token: 180 dias sem uso.
  Clique na notificação in-app abre a entidade pelo mesmo contrato de deep link.
- Preferência/opt-out por dispositivo (`enabled`, `showBodyOnLockScreen`,
  migração `20261215213000_push_device_preferences`, PATCH próprio): aparelho
  desabilitado nunca é alvo do plano e corpo na lock screen exige consentimento
  de todos os alvos. Deep link de deal corrigido para os params reais do
  CrmBoard (`funnel=Negocio&lead=<id>`); `?contact=`/`?company=` abrem o detalhe
  e `?activity=` seleciona a atividade quando está no período carregado.
- Dispatcher ligado ao plano de despacho: alerta individual retorna
  `dispatchPlan` (estado/dedup/deep link/TTL) sem fingir fila; plano respeita
  horário de silêncio (`deferred_quiet_hours`, prioridade alta fura) e token é
  validado por plataforma (web = subscription JSON https com chaves).
- Horário de silêncio persistido por dispositivo (migração
  `20261216090000_push_device_quiet_hours`, PATCH próprio): aparelho em silêncio
  sai dos alvos do plano (`deferredDeviceCount`), prioridade alta fura; backoff
  do sender futuro em `nextRetryDelayMs` (só transitório, teto 30min+jitter
  determinístico pela dedupKey).
- Painel de dispositivos na tela de Notificações (`PushDevicesPanel`): lista
  aparelhos do usuário e controla opt-out, lock screen e silêncio 22h–7h pela
  API própria, declarando que FCM/APNS ainda não enviam. Antes a API existia
  sem nenhuma UI (cliente morto) e o usuário não tinha como desligar o push.
- Log idempotente do plano (`PushDispatchLog`, migração
  `20261216131500_push_dispatch_log`, dedupKey única, sem conteúdo/PII):
  mesmo alerta repetido retorna `duplicate: true` no dispatcher e não gera
  segundo plano/envio futuro; conflito cross-tenant não revela o registro.
- Categorias silenciadas por aparelho (`disabledKinds`, migração
  `20261216135800_push_device_disabled_kinds`): plano exclui aparelho que
  silenciou o `kind` do alerta (`muted_by_category` se todos), painel tem
  toggle “Só alertas”.
- Badge do ícone no payload do plano: `unreadCount` real do destinatário
  (mesma contagem do sino, incluindo broadcast não lido), limitado a 0–999;
  falha da contagem omite o badge em vez de inventar número.
- Deep link com entidade e entrada não confiável tratada:
  `src/mobile/deeplinks/handler.ts` (https só do host canônico, query allowlistada,
  path profundo preservado, `buildPushDeepLink`),
  `android/.../MainActivity.java` e `ios/App/App/SceneDelegate.swift`
  (mesmo contrato, log sem query).

## Exige credencial/serviço externo (não implementado, não fingido)

1. **Plugin nativo de push** — `@capacitor/push-notifications` não está em
   `package.json` (plugins atuais nas linhas de dependências Capacitor).
   Adicionar exige aprovação do dono de `package.json`/lockfile, `cap sync` e
   build nativo. Sem plugin, nenhum token real é obtido no aparelho; o registro
   acima só recebe token de quem já o tiver.
2. **Android/FCM** — projeto Firebase, `android/app/google-services.json`
   (ausente; `android/app/build.gradle` só aplica o plugin se o arquivo existir),
   permissão `POST_NOTIFICATIONS` no `AndroidManifest.xml` **junto** do pedido
   runtime (declarar sem uso funcional viola `android/AGENTS.md`), canais de
   notificação e credencial do sender (service account) em segredo de CI/servidor,
   nunca no repo.
3. **iOS/APNS** — conta Apple Developer, capability Push Notifications,
   entitlement `aps-environment`, `UIBackgroundModes: remote-notification` no
   `Info.plist`, registro em `AppDelegate.swift`
   (`registerForRemoteNotifications` + callbacks de token/erro) e chave APNS
   (.p8) ou certificado em segredo. Sem Xcode/assinatura não há como validar.
4. **Sender servidor** — fila com idempotência/dedup, collapse key, TTL,
   prioridade, retry com backoff, poda de token inválido (respostas
   `UNREGISTERED`/410), recibos e métricas por tenant. Payload mínimo sem PII na
   lock screen, `data` com `notificationId` + deep link
   (`buildPushDeepLink`). Preferência/opt-out de push do usuário precisa de
   modelo próprio antes de qualquer envio individual.
5. **Links verificados** — domínio `app.birthhub360.com.br` com DNS+HTTPS
   (hoje é o default de `capacitor.config.ts` sem resolução confirmada),
   `/.well-known/assetlinks.json` assinado com o SHA-256 do keystore de release
   (Android App Link `autoVerify` já declarado no manifest) e
   `/.well-known/apple-app-site-association` + Associated Domains (iOS).
   Sem isso, resta o scheme custom `birthhub360://`, reivindicável por outro app.
6. **Validação em dispositivo** — permissão concedida/negada, token real,
   toque em foreground/background/app morto, cold start deslogado → login →
   entidade, rotação de token e logout em aparelho compartilhado. Emulador não
   prova APNS; FCM exige build com `google-services.json` real.

## Ordem sugerida (triagem Ester 108 + esta missão)

1. Verdade de estado + tenant + fim do broadcast implícito — feito neste recorte.
2. Registro de token (este recorte) revisado por Pietro/Vera/Nilo/Paco e integrado
   com migração + client regenerado.
3. Plugin nativo + permissões + credenciais via segredo; sender em fila com
   testes de token inválido/dedup/opt-out.
4. Links verificados (domínio, assetlinks, AASA) e validação em dispositivo.
5. Só então qualquer afirmação de entrega push; ressalva não fecha sem G4/NYX.
