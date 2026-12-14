# Safira (98) — Inventário de fontes de segredo + spec de consolidação Infisical

- **Data:** 2026-12-12 · **Despacho:** Agente 00 · **Modo:** somente leitura
- **Base lida:** clone texto puro `repo-fase0` (Fase 0, main `1370a4e9`); a main andou desde então — **reconfirmar nomes/contagens na main viva antes de executar**. Nenhum arquivo do repo editado, nenhum gate executado, sem push/PR/merge.
- **Regra deste documento:** só nomes, locais e custódia. **Nenhum valor de segredo** em nenhum artefato.

## 1. Inventário por fonte

| Fonte | Evidência (nomes) | Estado |
|---|---|---|
| Schema de env da aplicação | `src/config/env.ts` (585 linhas, ~111 identificadores de env) | Fonte de verdade de validação; fail-closed p/ segredos críticos (`CREDENTIALS_ENCRYPTION_KEY`, `BETTER_AUTH_SECRET`), placeholders bloqueados em produção |
| Catálogo de variáveis | `.env.example` (454 linhas, **205 nomes únicos**) | Mistura segredo, config e resíduo de serviços; ~67 nomes casam padrão sensível (`KEY/SECRET/PASSWORD/TOKEN/DSN/SALT`), 21 são URLs (várias carregam credencial embutida: `DATABASE_URL`, `DIRECT_URL`, `REDIS_URL`, webhooks) |
| Overlay de serviços | `docker-compose.services.yml` (483 linhas, 23 nomes referenciados) | Infisical presente como opt-in (`INFISICAL_ENCRYPTION_KEY`, `INFISICAL_AUTH_SECRET`, porta `8200:8080` em todas as interfaces); senhas de serviços com fallback a corrigir |
| Compose principal | `docker-compose.yml` (5 nomes) | `LITELLM_MASTER_KEY`, `MEILI_MASTER_KEY`, `MINIO_ROOT_*`, `REDIS_PASSWORD` |
| CI (GitHub Secrets) | workflows: `GROQ_API_KEY`, `OPENAI_API_KEY`, `POSTMAN_API_KEY`, `SONAR_TOKEN`, `SONAR_HOST_URL` (+ `GITHUB_TOKEN` automático) | Fonte separada, fora do Infisical hoje; entra no desenho, não some por decreto |
| Runtime EC2/local | `.env` do host (não lido, não versionado) | Fonte canônica de fato hoje; é o que a consolidação substitui por injeção |
| Banco (tenant) | chaves BYOK de clientes cifradas em repouso | **Não são segredos de env**; protegidas por `CREDENTIALS_ENCRYPTION_KEY`. Não migrar para o cofre de plataforma |
| Backup | passphrase do Bruno (19), custódia administrativa de Marcelo | Fora do Infisical por desenho (separação backup × chave); ver revisão da §4 do documento do Bruno |
| Futuro (34b) | `AUTH_TOKEN_INDEX_KEY` (índice cego HMAC, Pietro 11) | **Ainda não existe no código**; nasce já sob esta spec (ver §3) |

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

## 3. Item futuro: `AUTH_TOKEN_INDEX_KEY` (34b)

- Nasce como Tier 1: chave HMAC do índice cego de tokens de autenticação, com separação de domínio e dual-try na rotação (desenho do Pietro 11).
- Custódia: mesma classe de `PII_BLIND_INDEX_KEY`; provisionamento pelo procedimento desta spec, valor nunca em documento/chat.
- Rotação exige reindexação ou janela dual-try até o resíduo expirar; registrar identificador de versão e data, nunca o valor.
- Decisão já na fila do Marcelo: custódia da chave e canal de alerta do 34b. Esta spec não decide por ele; só reserva o lugar.

## 4. Spec de consolidação (Onda 1 tardia, após Mapa 19/34)

**Forma:** Infisical self-hosted, núcleo MIT, R$ 0. Sem Cloud Free, sem recurso EE (SAML, PIT, rotação automática, retenção de auditoria são pagos — o procedimento compensa manualmente).
**Sem SDK no app na primeira etapa:** injeção de env no boot/deploy preserva `src/config/env.ts` como validador e reduz acoplamento. `INFISICAL_TOKEN` hoje é opcional e não consumido; vira identidade de máquina do deploy, não do processo da aplicação.

Fases, cada uma com evidência própria:
1. **Endurecer o overlay** (93 Max + 98): bind loopback/rede privada (fim do `8200` público), remover fallbacks de senha do compose, dono nomeado de `docker-compose.services.yml` (órfão hoje), backup cifrado do Postgres/Redis do próprio Infisical.
2. **Secret-zero:** Tier 0 provisionado por Marcelo fora do cofre; identidade de máquina por ambiente (dev/preparação/produção separados), menor privilégio, token fora de CLI/cron/shell interativo, credencial 0600 do usuário de serviço.
3. **Ambiente não produtivo primeiro:** importar Tier 2/3 (após poda), injetar no boot, provar app sobe com env vindo do cofre e falha fechada sem ele.
4. **Backup/restore do cofre com dados sintéticos:** restore provado em ambiente isolado antes de qualquer segredo real depender dele; drill registrado.
5. **CI:** decidir por segredo — GitHub Secrets permanece para o que só o CI usa (Sonar, Postman); sync Infisical→GitHub só se houver ganho provado, nunca o caminho inverso.
6. **Produção:** só na preparação de produção, ordem expressa, migração por ambiente com rollback para injeção via env do host; revogar identidades/tokens do caminho antigo ao fim. Tier 1 migra por último, um por vez, com dual-read onde o schema já suporta.
7. **Runbook novo** EC2/local substituindo o de Render; inventário deste documento vira tabela viva (nome, tier, dono, última rotação — sem valores).

**Rollback em qualquer fase:** voltar a injeção para env do host e revogar a identidade de máquina; não apagar o cofre antes de restore e rotação provados.

## 5. Critérios de aceite e gates (na execução, clone nomeado)

- Nenhum segredo Tier 1–3 fora do cofre, exceto bootstrap Tier 0 documentado; meta não é "0 `.env`" absoluto.
- Porta do Infisical não pública; nenhum fallback de senha no compose; gitleaks/Semgrep verdes.
- Restore do cofre com dados sintéticos provado; app falha fechada sem cofre no ambiente de prova.
- Gates do escopo: typecheck, lint, build, testes afetados; G4 do Silas (09) sobre o pacote; uma frente de edição por árvore.
- Donos: 98 Safira (`env.ts`, `.env.example`, procedimento), 93 Max (compose), 94 Tess (CI/deploy), 90 Hélio (coordenação infra), 99 Vito (scan/rotação), 19 Bruno (backup, separado).

## 6. Decisões necessárias

**Do Marcelo (registradas, ativação só na preparação de produção):**
1. Custódia Tier 0: onde ficam `INFISICAL_ENCRYPTION_KEY`/`INFISICAL_AUTH_SECRET` e a cópia de emergência (só o fato se registra).
2. Custódia da `AUTH_TOKEN_INDEX_KEY` e canal de alerta do 34b (já na fila dele).
3. Ambiente não produtivo alvo da fase 3 e autorização do clone nomeado quando a execução for despachada (proposto: `blueprint-1-infisical-safira`).
4. Confirmar a poda Tier 3: segredo de serviço descartado sai do catálogo em vez de migrar.

**Do Agente 00:**
5. Nomear o dono de `docker-compose.services.yml` na matriz.
6. Sequenciar a execução após Mapa 19/34 e reconfirmar o inventário na main viva (base lida: `1370a4e9`).

Sem decisão pendente para aceitar esta spec como preparação; nada aqui autoriza executar, ativar ou gerar segredo.

## 7. Decisão de Marcelo (2026-12-12 21:02 -03)

Marcelo aprovou a recomendação da Safira neste chat ("Aprovo a recomendação da Safira"):

- **Custódia Tier 0:** primária no gerenciador de senhas pessoal de Marcelo, uma entrada por segredo (`INFISICAL_ENCRYPTION_KEY`, `INFISICAL_AUTH_SECRET` e, separada, a passphrase de backup), sem compartilhamento com agentes. Cópia de emergência offline em domínio de falha distinto (mídia cifrada ou papel lacrado em local seguro sob controle dele; não no host, não junto dos backups, não na mesma conta do gerenciador). Registra-se só o fato e a data da confirmação, nunca valor nem local. Confirmação de recuperação a cada 6 meses, só como fato. Geração somente na preparação de produção, por Marcelo.
- **Poda Tier 3 aprovada:** segredo de serviço descartado/adiado não migra; sai do catálogo junto com o serviço após conferência de referências em runtime, com revogação/apagamento da credencial na origem na execução. `VAULT_ROOT_TOKEN` é resíduo: remover, não migrar. Só migra segredo de serviço que fica.

Esta decisão não gera segredo, não ativa nada e não autoriza execução; vale para a execução futura da spec. Seguem pendentes, sem urgência: ambiente não produtivo alvo, clone nomeado na execução e custódia da `AUTH_TOKEN_INDEX_KEY`/canal de alerta do 34b.
