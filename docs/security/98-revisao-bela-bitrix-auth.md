# Parecer Safira (98) — desenho Bitrix auth da Bela (51), SHA 44716d31

- **Objeto:** `docs/integrations/BITRIX-AUTH-DESENHO-51.md` (190 linhas) no clone `birthub360-bela-bitrix-auth`, branch `agente/51-bitrix-auth`, commit `44716d31ccc7452ca9717dc39fd178bc71daf035`, base `a3ae7131`. SHA-256 do arquivo conferido: `78e176bd61ecd797e4ff473763db0f5b643669a6cf08e211ed758a8b3b2e34f4`.
- **Método:** leitura integral do desenho + G4 do Silas (APROVADO COM RESSALVAS). Somente leitura; nenhum segredo real gerado, rotacionado ou exposto; gates de código NÃO EXECUTADOS (entrega documental).
- **Veredito: APROVADO COM RESSALVAS como desenho.** As fatias A–D podem virar demandas próprias; as ressalvas S1–S6 abaixo entram no escopo delas antes de qualquer rotação real, que segue decisão de Marcelo com a Safira (ressalva R1 do Silas, mantida).

## O que está certo

- Achado central correto e importante: não há OAuth em produção; auth é webhook nas duas direções, e o cabeçalho falso do `tokenRefreshLock.ts` é risco operacional real em incidente.
- Inventário arquivo:linha sem valores, com cifra em repouso (AES-256-GCM, envelope, grace period da chave mestra) e superfícies nomeadas (Map em memória, fila sem URL, log limpo conferido por grep).
- Fatia A resolve o problema certo: rotacionar preservando `connectionId`, segredo inbound e evidência de sync, testando a URL nova antes de persistir e desativando a antiga depois, nessa ordem.
- Fatia B (dual-secret com expiração) e testes sintéticos bem desenhados; handoff de schema para Pietro/Vera respeitado.
- OAuth futuro (§4.5) corretamente tratado como decisão de produto, sem compromisso.

## Ressalva R2 do Silas atendida — onde cada credencial vive e quem acessa

| Credencial                                            | Onde vive                                                                          | Quem acessa                                                                                         |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| URL webhook de saída (é a credencial)                 | `BitrixConnection.webhookUrl` cifrada no banco; em claro só em memória do processo | ADMIN/GESTOR escrevem; serviços internos leem via resolver; ninguém lê pela API (só `portalDomain`) |
| Segredo inbound por conexão                           | `BitrixConnection.webhookSecret` cifrado; texto puro só na resposta da regeneração | ADMIN/GESTOR geram e colam no Bitrix; verificação por `safeEqual`                                   |
| Fallback `BITRIX24_WEBHOOK_URL`                       | Env do host, restrito por allowlist de orgs                                        | Operador do host; compartilhada entre orgs da allowlist                                             |
| Chave mestra `CREDENTIALS_ENCRYPTION_KEY` (+PREVIOUS) | Env do host hoje; cofre R$ 0 na consolidação                                       | Custódia administrativa de Marcelo (decisão 12/12 21:02); procedimento Safira                       |
| Webhook salvo no portal-comercial                     | `localStorage` do navegador do usuário, XOR reversível                             | Qualquer script da origem e quem usa o computador                                                   |
| Webhooks legados no histórico git                     | Histórico do repositório, rotacionados e confirmados em 2026-08-18                 | Quem tem acesso ao repo; URLs mortas, verificar periodicamente                                      |

## Ressalvas da Safira (entram nas fatias antes de executar)

- **S1 — Fatia A precisa amarrar o portal.** A rota aceita URL nova qualquer: admin colando URL de outro portal reaponta a conexão silenciosamente para tenant alheio. Exigir mesmo `portalDomain` da conexão atual, ou confirmação explícita com auditoria de domínio antigo→novo. Registrar também o `user_id` da URL (identificador, não segredo) na auditoria — troca de usuário técnico muda permissões. Definir prazo máximo de duas URLs vivas e evidência de desativação da antiga (quem confirmou, quando, resposta obtida).
- **S2 — Fatia B: previous cifrado e comparação sem oráculo.** `webhookSecretPrevious` entra em `encryptedModelFields` igual ao atual. A verificação compara contra atual e previous sempre (sem sair no primeiro match) para não vazar por tempo qual dos dois casou. Janela de 24 h é aceitável **com** alerta/log de uso do previous e expiração automática; sem alerta, reduzir para 4 h. Rate limit no endpoint inbound entra no escopo.
- **S3 — Segredo inbound fixo é o elo fraco.** Sem assinatura por requisição, token vazado forja payload dentro da janela de timestamp. Registrar como risco aceito com mitigação: rotação em troca de pessoal/admin do portal, alerta de anomalia de volume/origem e reavaliação se o Bitrix oferecer assinatura HMAC no plano usado.
- **S4 — Listagem de conexões sem `managementRoles`.** Qualquer papel autenticado do tenant lista `portalDomain` + `hasWebhookSecret`. Hostname é informação do tenant e facilita reconhecimento; restringir a ADMIN/GESTOR ou justificar por escrito no desenho da fatia.
- **S5 — Legado em texto puro é prioridade, não higiene.** Se restarem linhas `Setting.bitrix_webhook_url` em claro, tratar como credencial exposta: inventariar só contagem, expurgar com registro e rotacionar os webhooks afetados assim que a Fatia A existir. O mesmo vale para o fallback env: registrar quem acessa o env do host, auditar mudança na allowlist e dar prazo de remoção do DEBT-0006. Variáveis mortas do `.env.example` saem na poda Tier 3 já aprovada por Marcelo.
- **S6 — localStorage XOR: recomendação é remover o "Salvar webhook".** XOR é ofuscação, não cifra; credencial de portal em navegador compartilhado/XSS está fora de qualquer rotação. Decisão é de Marcelo, mas a recomendação técnica da Safira é remover; até lá, runbook manda limpar e tratar como exposta em troca de usuário do computador.
- **S7 — Superfície interna da URL.** Trocar a chave dos Maps de pacing/circuit-breaker de URL completa para `connectionId` ou hash da URL; inventariar chamadores de `getConnectionWebhookUrl`; regra de lint/revisão: nunca logar objeto conexão nem erro de `safeFetch` sem redação da URL. Grep limpo hoje não protege o log de amanhã.
- **S8 — Auditoria e alerta de rotação.** Rotação (Fatia A/B) gera evento de auditoria sem segredo e notificação ao admin da org; tentativas repetidas de `testWebhook` falhando na rota de rotação alertam (sondagem). Chave mestra: remoção do `CREDENTIALS_ENCRYPTION_KEY_PREVIOUS` só após re-cifra verificada (`reencrypt-credentials --verify`), conforme custódia Tier 0 já decidida.

## Limites deste parecer

Aprova o desenho no SHA exato, com as ressalvas acima incorporadas às fatias. Não autoriza gerar/rotacionar segredo real, push, PR, merge, deploy ou produção (NO-GO mantido). Qualquer mudança no documento ou implementação das fatias pede G4 do Silas no SHA novo antes de publicar, pela regra 007.

## Revalidação MEFESTO 18/12/2026 (main viva `6bac264e…`)

Parecer preservado como registro histórico do desenho avaliado
(SHA `44716d31`); a dependência do desenho de auth Bitrix do #856
segue aberta e este documento não aprova implementação. Reavaliar no
SHA final do veículo que executar o desenho.
