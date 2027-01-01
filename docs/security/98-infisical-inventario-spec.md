# Safira (98) — Tiers de custódia de segredos e decisões (complemento ao #895)

- **Data original:** 2026-12-12 · **Revalidação MEFESTO:** 18/12/2026,
  main viva `6bac264e…`
- **Regra deste documento:** só nomes, locais e custódia. **Nenhum valor
  de segredo** em nenhum artefato.

## Dedup #917 × #895 (18/12/2026)

O inventário de fontes de segredo e a spec de consolidação Infisical
secret-zero têm **um só veículo: o #895**
(`docs/security/INVENTARIO_FONTES_SEGREDO.md`,
`docs/security/INFISICAL_SECRET_ZERO_SPEC.md` e o runbook
`docs/security/runbooks/INFISICAL_BACKUP_RESTORE_SINTETICO.md`),
revalidados sobre a main viva. As seções originais deste arquivo que
duplicavam inventário por fonte, item futuro e fases de consolidação
foram removidas daqui para não manter duas cópias defasadas; o texto
original permanece no histórico deste PR (commit pai). O conteúdo
**único** do #917 é preservado abaixo: classificação por tiers de
custódia e as decisões registradas. A spec da `AUTH_TOKEN_INDEX_KEY`
vive em `98-auth-token-index-key-spec.md` e a revisão do desenho
Bitrix em `98-revisao-bela-bitrix-auth.md`, neste mesmo PR.

## 2. Classificação por custódia (quem guarda, quem rotaciona)

**Tier 0 — bootstrap, custódia administrativa de Marcelo, fora do cofre que protegem:**
`INFISICAL_ENCRYPTION_KEY`, `INFISICAL_AUTH_SECRET`, passphrase de backup (Bruno 19).
Perda = cofre/backups irrecuperáveis. Cópia de emergência em domínio de falha distinto, registrada só como fato.

**Tier 1 — raiz criptográfica/auth da aplicação, rotação com procedimento e janela:**
`CREDENTIALS_ENCRYPTION_KEY` (+ `CREDENTIALS_ENCRYPTION_KEY_PREVIOUS`, suporte a rotação já no schema), `PII_BLIND_INDEX_KEY`, `PII_SEARCH_HMAC_SECRET`, `BETTER_AUTH_SECRET`, `PUBLIC_LEAD_IP_HASH_SECRET` e, quando nascer, `AUTH_TOKEN_INDEX_KEY`.
Trocar sem dual-read/dual-try quebra dado cifrado e índice cego. Sequenciamento crítico já documentado em `docs/security/SECRETS_MANAGER_MIGRATION.md:49-73` (runbook mira Render, aposentado — atualizar p/ EC2/local).

**Tier 2 — segredos de runtime da aplicação, migram para o cofre:**
`DATABASE_URL`, `DIRECT_URL`, `REDIS_URL`, `PLATFORM_OPERATOR_TOKEN`, `SMTP_PASS`, segredos de webhook (`BIRTHHUB360_WEBHOOK_SECRET`, `BIRTH_VOICES_WEBHOOK_SECRET`, `CHATWOOT_WEBHOOK_SECRET`, `EMAIL_INBOUND_WEBHOOK_SECRET`, `SIGNATURE_INBOUND_WEBHOOK_SECRET`, `THREECX_WEBHOOK_SECRET`), OAuth (`GOOGLE_CLIENT_SECRET`, `MICROSOFT_CLIENT_SECRET`, `CASDOOR_CLIENT_SECRET`), storage (`STORAGE_SECRET_ACCESS_KEY`), chaves de provedores da plataforma (IA, busca, enriquecimento, voz, mapas).
Nota BYOK: chave de provedor **do cliente** não é Tier 2; só a da plataforma.

**Tier 3 — segredos de serviços do overlay, podar antes de migrar:**
senhas/chaves de Chatwoot, Flowise, Langfuse, LiteLLM, LiveKit, Meilisearch, MinIO, n8n, OpenWebUI, Plane, Postal, Qdrant, Superset, Typesense, Woodpecker, Grafana, ClickHouse, Vault (`VAULT_ROOT_TOKEN` — resíduo de outro cofre, remover, não migrar).
Regra: serviço descartado/adiado no Blueprint **não** ganha segredo migrado; o nome sai do catálogo junto com o serviço. Migrar tudo sem poda só transfere o resíduo para dentro do cofre.

**Não-segredo:** config operacional (timeouts, rate limits, flags, URLs públicas) e `VITE_*` (vai para o bundle do navegador — nunca tratar como segredo nem colocar segredo ali). Config pode ficar em env versionável por ambiente; só Tier 0–3 vai ao cofre.

## 6. Decisões necessárias

**Do Marcelo (registradas, ativação só na preparação de produção):**

1. Custódia Tier 0: onde ficam `INFISICAL_ENCRYPTION_KEY`/`INFISICAL_AUTH_SECRET` e a cópia de emergência (só o fato se registra).
2. Custódia da `AUTH_TOKEN_INDEX_KEY` e canal de alerta do 34b (já na fila dele).
3. Ambiente não produtivo alvo da fase 3 e autorização do clone nomeado quando a execução for despachada (proposto: `blueprint-1-infisical-safira`).
4. Confirmar a poda Tier 3: segredo de serviço descartado sai do catálogo em vez de migrar.

**Do Agente 00:** 5. Nomear o dono de `docker-compose.services.yml` na matriz. 6. Sequenciar a execução após Mapa 19/34 e reconfirmar o inventário na main viva (base lida: `1370a4e9`).

Sem decisão pendente para aceitar esta spec como preparação; nada aqui autoriza executar, ativar ou gerar segredo.

## 7. Decisão de Marcelo (2026-12-12 21:02 -03)

Marcelo aprovou a recomendação da Safira neste chat ("Aprovo a recomendação da Safira"):

- **Custódia Tier 0:** primária no gerenciador de senhas pessoal de Marcelo, uma entrada por segredo (`INFISICAL_ENCRYPTION_KEY`, `INFISICAL_AUTH_SECRET` e, separada, a passphrase de backup), sem compartilhamento com agentes. Cópia de emergência offline em domínio de falha distinto (mídia cifrada ou papel lacrado em local seguro sob controle dele; não no host, não junto dos backups, não na mesma conta do gerenciador). Registra-se só o fato e a data da confirmação, nunca valor nem local. Confirmação de recuperação a cada 6 meses, só como fato. Geração somente na preparação de produção, por Marcelo.
- **Poda Tier 3 aprovada:** segredo de serviço descartado/adiado não migra; sai do catálogo junto com o serviço após conferência de referências em runtime, com revogação/apagamento da credencial na origem na execução. `VAULT_ROOT_TOKEN` é resíduo: remover, não migrar. Só migra segredo de serviço que fica.

Esta decisão não gera segredo, não ativa nada e não autoriza execução; vale para a execução futura da spec. Seguem pendentes, sem urgência: ambiente não produtivo alvo, clone nomeado na execução e custódia da `AUTH_TOKEN_INDEX_KEY`/canal de alerta do 34b.
