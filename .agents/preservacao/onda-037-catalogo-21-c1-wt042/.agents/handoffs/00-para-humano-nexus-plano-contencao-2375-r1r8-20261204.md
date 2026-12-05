# HANDOFF — Plano de contenção Docker API 2375 + rotação R1–R8

De: Agente 00 — Astra / planejador read-only da missão **B360-MISSAO-NEXUS-PRIME-001**
Para: Orquestrador Humano / Operador com acesso ao host `192.168.0.116`
Data: 2026-12-04
Status: **aguardando autorização humana — nenhuma ação executada**
Prioridade: **bloqueador**
Escopo: C-04 / DEL-07 / PEND-027 / RES-045-03 / DEL-08 (contexto)

## 1. Sumário executivo

O risco tem duas naturezas distintas e não deve ser tratado como uma única rotação:

1. **Docker Engine API remota `192.168.0.116:2375` sem TLS/auth** — se ainda estiver alcançável, permite controle total do daemon por qualquer host autorizado pela rede/firewall. A contenção correta é primeiro **restringir ou remover a exposição TCP** e, em seguida, migrar o acesso administrativo para canal autenticado (`ssh://` é o alvo já decidido pelo Agente 10). Credenciais já expostas não são invalidadas pela contenção.
2. **Credenciais R1–R8** — lista original do Agente 99/Vito para os secret alerts históricos do GitHub. A maioria viveu em `.env.codespace` ou em arquivo sanitizado; R1 é uma chave Google/Firebase/AI Studio e R8 é um segredo de webhook que exige confirmação/coordenação com emissor externo.

**Recomendação:** executar a Fase 1 de contenção do 2375 antes de qualquer rotação. Depois rotacionar R1–R8 em ordem de risco e dependência, com inventário prévio, backup e validação positiva/negativa. Nenhum valor de segredo deve ser copiado para este documento, tickets, logs ou relatórios.

## 2. Limitações desta análise

- Modo executado: **somente leitura**. Não foi feita conexão, `curl`, `docker`, scan ou tentativa de autenticação contra `192.168.0.116:2375`.
- Nenhuma credencial foi lida, impressa, copiada ou rotacionada.
- Não há acesso administrativo remoto comprovado ao host `192.168.0.116`; a documentação indica que SSH/WinRM estavam filtrados em 2026-11-10.
- O estado atual do 2375 está **documentalmente conflitante**: o handoff `00-para-10-docker-2375-sem-autenticacao.md` foi marcado como `resolvido` após um teste com timeout em 2026-11-19, mas o próprio corpo registra que a exposição seguia ativa em 2026-11-14, `.agents/ESTADO_ATUAL.md` mantém C-04 ativo e a missão atual o trata como risco ativo. Portanto, **não assumir bloqueado nem exposto sem revalidação humana/autorizada**.

## 3. Fatos verificados — Docker 2375

### 3.1 O que está documentado

- Host: `192.168.0.116`; rede: LAN `192.168.0.0/24`.
- Em 2026-11-10, `curl http://192.168.0.116:2375/version` respondeu HTTP 200 e `GET /containers/json` e `/images/json` listaram recursos sem credencial. `https://192.168.0.116:2376/version` não respondeu — TLS não estava configurado.
- Host descrito como Docker Desktop 4.96.3 em Windows/WSL2.
- Workstation autorizada de desenvolvimento: `192.168.0.179`, usando `DOCKER_HOST=tcp://192.168.0.116:2375`.
- Em 2026-11-14, nova verificação reportou HTTP 200 e o script classificou o alvo como `EXPOSTO`.
- Em 2026-11-19, o mesmo handoff registra `verify-docker-2375-restriction.sh --expect blocked` com resultado `BLOQUEADO` e `curl` com timeout; a interpretação formal como `resolvido` conflita com o estado global posterior.

Fontes:
- `.agents/handoffs/00-para-10-docker-2375-sem-autenticacao.md:12-24, 56-104, 106-132`
- `.agents/runs/2026-11-10-ordem01-docker-2375-contencao.md:7-25, 27-50, 52-115`
- `.agents/ESTADO_ATUAL.md:43`

### 3.2 Onde/provavelmente como está configurado

Nenhum `docker-compose*.yml` publica a porta 2375 nem monta o socket do Docker. A exposição é do **host/daemon**, não dos serviços da aplicação. Hipóteses documentadas:

1. `netsh interface portproxy` encaminhando `0.0.0.0:2375` para Docker/WSL — hipótese mais provável.
2. Docker Desktop configurado para expor daemon TCP sem TLS combinado com portproxy ou WSL mirrored networking.
3. Regra de firewall/NAT manual.

Comandos de diagnóstico já documentados para execução **local no host**, não remotamente:

```powershell
netsh interface portproxy show all
Get-NetTCPConnection -LocalPort 2375 -State Listen | Select LocalAddress,LocalPort,OwningProcess
Get-Process -Id (Get-NetTCPConnection -LocalPort 2375 -State Listen).OwningProcess
```

### 3.3 Quem consome o Docker remoto

- **Workstation de desenvolvimento `192.168.0.179`:** usa `DOCKER_HOST=tcp://192.168.0.116:2375` para operar o daemon remoto.
- **Harness de testes local:** `scripts/test/prepare-integration-env.js` lê `DOCKER_HOST`, reescreve hosts de URLs de serviço e executa `docker ps`, `docker compose up`, `docker exec`, `docker run` para preparar `birthhub_postgres`, `birthhub_redis` e `birthhub_meilisearch` antes de `test:integration`/`test:e2e`.
- **`package.json`:** `pretest:integration` e `pretest:e2e` chamam `node scripts/test/prepare-integration-env.js`; `infra:up`, `docker:up`, `load:k6`, `security:*` e afins também usam Docker CLI/Compose.
- **Não há evidência de que a aplicação em produção consuma `192.168.0.116:2375`.** O daemon remoto é ambiente de desenvolvimento/teste compartilhado.

Pontos de código:
- `scripts/test/prepare-integration-env.js:121-160, 174-191, 279-371, 488-531`
- `package.json:35-47, 71-75`

### 3.4 Artefatos já versionados

- `infrastructure/security/apply-docker-2375-allowlist.ps1` — cria regras Allow somente para IPs autorizados; idempotente; exige admin no host.
- `infrastructure/security/verify-docker-2375-restriction.sh` — verifica se 2375 está `EXPOSTO` ou `BLOQUEADO`; suporta `--expect blocked|allowed`.
- `infrastructure/security/DOCKER-REMOTE-DAEMON.md` — decisão e runbook: allowlist imediata → SSH definitivo → demais portas expostas → resposta a incidente.

## 4. Credenciais R1–R8 — classificação por nome/tipo

Fonte primária da lista: `.agents/handoffs/99-para-00-pend179-triagem-e-waivers.md:20-32` e `.agents/runs/20261130-agente99-pend179.md:18-31`. Nenhum valor foi reproduzido.

| ID | Credencial/tipo | Onde viveu / estado no HEAD | Uso e dependências | Impacto de rotacionar | Janela sugerida | Rollback |
|---|---|---|---|---|---|---|
| **R1** | `google_api_key` — chave Google AI Studio/Firebase do projeto `gen-lang-client-0515701892` | `agente-codigo-local/firebase-applet-config.json` no commit `30385d46dc`; sanitizada para placeholder em `dac26ae32f`; HEAD contém placeholder | O arquivo atual ainda é a config do applet em `agente-codigo-local`; o produto principal usa `GEMINI_API_KEY` em `src/config/env.ts:173`, `src/lib/voice-runtime/providers/LLMGateway.ts:140-157`, `GeminiProvider.ts:19-23`, `src/lib/voice-hub/controllers/ai.controller.ts:7-10` e `src/features/prospecting/outbound/server/ai.ts:43-49`. Confirmar se a chave revogada é a mesma usada como `GEMINI_API_KEY` ou credencial separada do Firebase/AI Studio. | Revogar a chave antiga no GCP/AI Studio. Se estiver em uso, emitir nova e atualizar o ambiente correto. Efeito: chamadas Gemini/Firebase que usarem a chave passam a falhar até atualização. | **Imediato/P0**, sem esperar janela ampla; emissão de substituta pode ser separada. | Não é possível “reativar” chave revogada. Rollback operacional = emitir/usar nova chave e atualizar consumidores; se for só histórica, nenhuma ação de runtime. |
| **R2** | `BETTER_AUTH_SECRET` — segredo de sessão/token Better Auth | `.env.codespace` em `f0b25e3c3b`; removido em `3362f8bfce`; não está no HEAD | Assina sessões Better Auth em `src/lib/auth.ts:51-54`; validado em produção por `src/config/env.ts:456-501`; também assina `state` OAuth Google em `src/features/integrations/google/google.service.ts:55-78`. | Invalida todas as sessões ativas; usuários são deslogados; tokens de verificação/reset e estados OAuth em andamento falham. | Janela de manutenção se houver ambiente compartilhado; emergencial se confirmado comprometimento. | Restaurar valor antigo tecnicamente reabre sessões antigas, mas derrota a contenção. Preferível comunicar novo login; usar valor anterior só como contingência de incidente com novo ciclo de rotação. |
| **R3** | `CREDENTIALS_ENCRYPTION_KEY` — chave mestra AES-256-GCM de credenciais de integração | `.env.codespace` em `f0b25e3c3b`; não está no HEAD | Usada por `src/lib/crypto/secretFields.ts`, `src/lib/security/credentialCrypto.ts`, Prisma interceptors via `src/lib/prisma.ts` e scripts `scripts/security/reencrypt-credentials.ts`. Cifra credenciais persistidas de integrações (Bitrix/Google/3CX e models declarados em `encryptedModelFields.ts`). Suporta grace period por `CREDENTIALS_ENCRYPTION_KEY_PREVIOUS` (`src/config/env.ts:37-42`). | Sem re-cifragem, dados `enc:v1` ficam ilegíveis. Exige congelar escritas, inclusive workers/sockets WhatsApp que regravam `wa-auth:*`, snapshot, dry-run, apply e verify. | Janela estrita de manutenção; nunca rotacionar só trocando env. | Manter chave anterior em `CREDENTIALS_ENCRYPTION_KEY_PREVIOUS` até verify completo; snapshot do banco/Redis permite restaurar estado anterior, mas restaurar chave antiga reabre o risco — usar só para recuperação, depois rotacionar de novo. |
| **R4** | `PII_BLIND_INDEX_KEY` — chave HMAC-SHA256 do índice cego de PII | `.env.codespace` em `f0b25e3c3b`; não está no HEAD | Usada por `src/lib/crypto/piiIndex.ts` para índices de `Contact.email/phone/whatsapp`; suporta busca exata, deduplicação e fluxos dependentes de opt-out/webhooks. Em produção é fail-closed (`src/config/env.ts:51`, `piiIndex.ts:31-50`). | Sem reindexação, contatos existentes ficam invisíveis para busca exata/dedup/opt-out. Requer backfill com a nova chave. | Janela de manutenção com app/workers consistentes; pode seguir R3 na mesma janela se DB estivervel. | Snapshot do banco + reindexação com chave anterior; após nova chave confirmada, não voltar à antiga sem novo ciclo de rotação. |
| **R5** | `DATABASE_URL` / `DIRECT_URL` — URLs PostgreSQL com credencial | `.env.codespace` em `f0b25e3c3b`; não está no HEAD | Runtime usa `DATABASE_URL` em `src/lib/prisma.ts:35`, `src/lib/ai/checkpointer.ts:38`, `src/lib/queue/checkpointerPrune.worker.ts:31`; CLI/migrations preferem `DIRECT_URL` em `prisma.config.ts:17-42`. CI usa credenciais próprias de teste (`.github/workflows/ci.yml:144-147`). Produção atual documentada como AWS EC2 single-node (`docs/operations/PRODUCTION_ARCHITECTURE.md:14-31`); Render/Neon constam arquivados (`docs/deploy/README.md:29-45`). | Trocar senha/role sem atualizar todos os consumidores derruba app, workers, Prisma CLI, scripts e testes que apontem para o mesmo banco. Se for credencial de produção, tratar como incidente. | Janela de baixa atividade; evitar coincidir com migrations ou rotação R3/R4. | Reverter senha/role e envs para estado anterior é tecnicamente possível, mas reabre credencial comprometida; usar só como contingência com plano de nova rotação. Criar role/credencial nova pode ser alternativa menos disruptiva, se aprovado. |
| **R6** | `STORAGE_SECRET_ACCESS_KEY` / `MINIO_SECRET_KEY` — credenciais S3/MinIO | `.env.codespace` em `f0b25e3c3b`; não está no HEAD | `src/lib/storage/index.ts:19-31` usa `STORAGE_ACCESS_KEY_ID`/`STORAGE_SECRET_ACCESS_KEY` ou `MINIO_ACCESS_KEY`/`MINIO_SECRET_KEY`; `src/features/mobile/server/mobileFieldMeeting.service.ts:282-289` também consome; compose MinIO usa `MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD` em `docker-compose.yml:54-89`; script de teste em `scripts/storage/test-minio-storage.ts:55-59`. | Upload/download de anexos e fluxos que dependem de storage falham até app e MinIO/S3 externo sincronizarem novas credenciais. | Janela moderada; pode ser feita antes de R5/R3/R4 por ser relativamente independente. | Se o provedor permitir múltiplas chaves/policies, manter antiga temporariamente e revogar após validação; senão restaurar env anterior como contingência. |
| **R7** | `MEILI_MASTER_KEY`, `LITELLM_KEY`, `LITELLM_MASTER_KEY` — chaves de busca e gateway de IA | `.env.codespace` em `f0b25e3c3b`; não está no HEAD | `MEILI_MASTER_KEY` alimenta `src/lib/search/index.ts:5-24` e o container de teste dedicado em `prepare-integration-env.js:488-527`. `LITELLM_KEY` alimenta gateway/embeddings (`src/lib/ai/gateway/providers/litellm.provider.ts:19-21`, `embeddings.ts:46-64`, `streaming-fallback.ts:94-99`). `LITELLM_MASTER_KEY` é exigido pelo container LiteLLM (`docker-compose.yml:95-104`) e aparece como `OPENAI_API_KEY` do OpenWebUI (`docker-compose.services.yml:62-73`). | Busca falha por 401; chamadas de IA/embeddings falham; OpenWebUI perde acesso ao LiteLLM; smoke `verify:integrations` falha. | Janela moderada, fora da janela mais crítica de DB/cifra se possível. | Restaurar envs anteriores e recriar containers; se LiteLLM/OpenWebUI suportarem múltiplas chaves, preferir adicionar nova antes de revogar antiga. |
| **R8** | `BIRTHHUB360_WEBHOOK_SECRET` — segredo compartilhado de webhook de voz | Histórico; código atual é fail-closed | Validado em `src/config/env.ts:230-232,522-527`, `src/features/integrations/birth-voice/voiceResult.webhook.ts:120-128`, `src/lib/voice-hub/features/prospecting/routes/birthhub360.routes.ts:56-61,164-170`; runbook `docs/security/runbooks/ROTATE_INBOUND_WEBHOOK_SECRETS.md:10-21,25-60` identifica endpoint `/api/webhooks/voice-result` e origem Bland AI/Gateway de Voz. O handoff original citava painel Render, mas a arquitetura atual documenta produção AWS EC2 (`docs/operations/PRODUCTION_ARCHITECTURE.md:5-12`). | Se alterado sem coordenar o emissor, webhooks de resultado de voz passam a ser rejeitados; se removido, endpoint responde 503. | Janela coordenada com provedor de voz; idealmente com suporte a segredo antigo+novo no emissor. | Não há evidência de dual-secret no código; rollback = restaurar segredo anterior no app e no emissor, o que reabre risco. Preferir confirmar primeiro se o valor atual já difere do literal histórico. |

Observação de escopo: R9 do relatório do Agente 99 é Dependabot/lockfile, não credencial; permanece ligado a RES-045-03/RES-045-02, mas não entra nesta rotação.

## 5. Fase 1 — Contenção imediata do Docker 2375

Objetivo: impedir novos acessos não autorizados **sem derrubar o desenvolvimento autorizado**. Nenhuma etapa abaixo foi executada.

### 5.1 Ação recomendada — allowlist de firewall no host

Executar **localmente no host `192.168.0.116`**, como administrador:

```powershell
.\infrastructure\security\apply-docker-2375-allowlist.ps1 -AllowedIPs 192.168.0.179
```

Adicionar outros IPs somente se forem estações de agentes/dev explicitamente autorizadas. O script cria somente regras Allow; o inbound default do Windows bloqueia o restante. É reversível (remover regras `Docker2375-Allow-DevOnly`) e não reinicia containers.

Validação obrigatória:

- De host **não autorizado**: `verify-docker-2375-restriction.sh --expect blocked` deve retornar `BLOQUEADO`.
- Do workstation autorizado: `--expect allowed` e `docker ps` devem continuar funcionando.
- `npm run test:integration` deve manter Postgres/Redis/Meilisearch acessíveis via `DOCKER_HOST`.

### 5.2 Ação definitiva — remover exposição TCP e usar canal autenticado

Alvo técnico já decidido pelo Agente 10: **`ssh://`**, não TLS 2376 como primeira etapa.

Sequência:

1. No host, identificar e remover a publicação TCP: `portproxy`, configuração Docker Desktop ou regra de firewall/NAT que exponha 2375.
2. Provisionar OpenSSH Server no host ou acesso administrativo equivalente aprovado.
3. Gerar par de chaves dedicado para o acesso Docker — não reutilizar `Birthub360.pem`, que é da infra AWS.
4. No workstation, criar/ajustar `docker context` para `ssh://usuario@192.168.0.116` e validar `docker -H ssh://usuario@192.168.0.116 ps`.
5. Atualizar `DOCKER_HOST`/contexto nas estações autorizadas e nos `.env`/`.env.test` locais necessários.
6. Confirmar que `prepare-integration-env.js` continua resolvendo o host remoto corretamente; o script já trata `tcp://`, mas `ssh://` muda o endpoint do daemon, não o host publicado dos serviços — validar empiricamente antes de fechar TCP.
7. Remover qualquer escuta residual em 2375 e repetir verificação de IP não autorizado.

Observação técnica: TLS mútuo na Docker Engine API é possível em princípio, mas é mais trabalhoso e não é o caminho já escolhido/documentado para este ambiente Windows/WSL2 sem canal admin. SSH também criptografa e autentica o canal inteiro, enquanto TLS na API ainda exige gestão de certificados e autorização de clientes.

### 5.3 Alternativa de contenção total, se SSH não puder ser provisionado rápido

Se o risco for inaceitável e a LAN compartilhada, desligar a exposição TCP 2375 por completo é mais seguro que manter `tcp://` para um único IP. Custo: desenvolvimento/testes que dependem do daemon remoto param até existir Docker local ou túnel aprovado. Isso deve ser decisão humana explícita porque causa indisponibilidade.

### 5.4 Escopo adicional do mesmo risco

O diagnóstico original também encontrou Postgres `5434`, Redis `6379`, Meilisearch `7700`, MinIO `9000/9001`, LiteLLM `4000`, Ollama `11434` e stack `5435/6380` escutando em `0.0.0.0` (`.agents/runs/2026-11-10-ordem01-docker-2375-contencao.md:7-21`). Fechar 2375 não fecha essas portas. Após conter a API, aplicar o mesmo padrão de allowlist às portas de dados/serviços ou registrar risco aceito formalmente.

## 6. Fase 2 — Rotação R1–R8

### 6.1 Pré-condições obrigatórias

Antes de rotacionar qualquer item:

1. Contenção do 2375 verificada por evidência (`blocked` de IP não autorizado e `allowed`/SSH do autorizado).
2. Inventário Passo 0 do runbook `docs/security/runbooks/ROTATE_DEVSTACK_EXPOSED_SECRETS.md` executado por operador no host/ambiente correto, cobrindo `Config.Env`, `Config.Cmd`, `Config.Entrypoint`, `Config.Args`, `Healthcheck.Test` e mounts — sem copiar valores.
3. Para cada R1–R8, confirmar **onde o valor ainda existe hoje**: `.env` local, `.env.test`, host 116, estações da LAN, Codespace, AWS EC2, Infisical/Render legado, GitHub Actions/secrets, provedores externos.
4. Confirmar se algum valor é compartilhado com produção/homologação. Se sim, tratar como incidente de credencial de produção e escalar antes da rotação.
5. Janela de manutenção aprovada, responsáveis nomeados, canal seguro para segredos e plano de comunicação.
6. Snapshots/backups quando a rotação tocar dados persistidos: Postgres, Redis/`wa-auth`, volumes MinIO/Meilisearch e qualquer vault de serviço.
7. Autorização humana expressa para cada credencial/ambiente. Agentes não recebem nem manipulam valores.

### 6.2 Ordem recomendada

| Ordem | Item | Motivo |
|---:|---|---|
| 1 | **R1** — chave Google/Firebase/AI Studio | P0, exposição histórica pública; revogação é independente e de baixo acoplamento. |
| 2 | **R8** — `BIRTHHUB360_WEBHOOK_SECRET` | Depende de coordenação com emissor externo; primeiro confirmar se valor atual já é distinto do literal histórico. |
| 3 | **R2** — `BETTER_AUTH_SECRET` | Invalida sessões; fazer em janela comunicada se o segredo for reutilizado. |
| 4 | **R7** — `MEILI_MASTER_KEY`, `LITELLM_KEY`, `LITELLM_MASTER_KEY` | Relativamente independente; atualiza app, containers e clientes de IA/busca. |
| 5 | **R6** — storage/MinIO/S3 | Independente de DB/cifra; validar upload/download antes de seguir. |
| 6 | **R5** — `DATABASE_URL`/`DIRECT_URL` | Alta dependência; exige role(s), connection strings e consumers sincronizados. |
| 7 | **R3** — `CREDENTIALS_ENCRYPTION_KEY` | Mais complexo; re-cifragem com grace period e freeze de escritas. Fazer após DB estável e backup. |
| 8 | **R4** — `PII_BLIND_INDEX_KEY` | Requer backfill/reindexação; depende de DB estável e, idealmente, da nova `CREDENTIALS_ENCRYPTION_KEY` já ativa para decifrar PII. |

Se a avaliação de Passo 0 mostrar que R2–R7 eram defaults/dev-only e nenhum serviço os usa, a rotação pode ser simplificada para revogação/substituição dos defaults e atualização dos ambientes que ainda os consomem — sem downtime relevante. Se qualquer item for de produção, aplicar o runbook específico e tratar como incidente.

### 6.3 Validação por credencial — sem registrar valores

- **R1:** console GCP/AI Studio mostra chave antiga revogada; chamada de API com chave antiga retorna 400/401/403; se houver substituta, smoke do consumidor afetado passa.
- **R2:** login real emite sessão; cookie/sessão antiga é rejeitado (`401` ou sessão nula); fluxo Google OAuth `state` funciona.
- **R3:** `scripts/security/reencrypt-credentials.ts --verify` retorna código 0 com a nova chave; dry-run pós-apply sem pendências; apenas com chave antiga, verify falha; workers WhatsApp parados/reiniciados na janela.
- **R4:** `scripts/security/backfill-contact-pii.ts --dry-run` e apply concluídos; busca exata de contato retorna resultado; query com hash antigo retorna 0 linhas.
- **R5:** `psql`/Prisma `migrate status`/`/health/ready` passam com novas URLs; autenticação com senha antiga falha; app/workers/scripts usam os novos valores.
- **R6:** upload/download ou `scripts/storage/test-minio-storage.ts` passa com nova credencial; credencial antiga é rejeitada pelo storage.
- **R7:** Meilisearch `/health` e busca passam com nova chave e falham com antiga; LiteLLM `/health/liveliness` e um smoke de embedding/chat passam; OpenWebUI autentica no LiteLLM se estiver em uso.
- **R8:** webhook assinado com segredo novo retorna `200`; segredo antigo retorna `401/403`; emissor externo confirma entrega após a troca.

### 6.4 Comunicação e registro

- Avisar usuários sobre logout/sessões invalidadas quando R2 for executada.
- Avisar operação sobre possível rejeição breve de webhook durante R8.
- Registrar em handoff/runbook: data/hora, ambiente, credenciais rotacionadas por nome, evidências de validação ± e responsáveis — **nunca valores**.
- Após confirmação humana, atualizar `RES-045-03`, `ESTADO_ATUAL.md` e o estado de PEND-027/C-04 somente por agente autorizado, com evidência.

## 7. O que o agente pode fazer vs. o que exige autorização humana

| Atividade | Classificação | Observação |
|---|---|---|
| Ler docs, handoffs, composes, scripts e produzir este plano | Agente pode | Já executado em modo read-only. |
| Manter/atualizar runbooks e artefatos versionados | Agente pode, com ownership/handoff | `infrastructure/security/**` pertence ao Agente 10; docs/runbooks precisam de coordenação. |
| Preparar checklist de inventário e comandos de validação | Agente pode | Sem executar contra o daemon ou secrets. |
| Rodar `verify-docker-2375-restriction.sh` | **Somente após autorização e fora do escopo atual** | A missão proibiu conexão com 2375; futura verificação deve ser de IP não autorizado e/ou autorizado, com evidência. |
| Executar firewall, portproxy, Docker Desktop, OpenSSH, TLS ou desligar 2375 | **Humano/operador no host** | Não há canal admin remoto comprovado. |
| Rotacionar/revogar R1–R8 em GCP, GitHub, AWS EC2, provedores de voz, MinIO/S3, Postgres, Redis, Meili, LiteLLM | **Humano/operador com acesso aos painéis** | Agentes não recebem valores nem executam rotação. |
| Editar `.env`, `.env.test`, secrets de CI ou variáveis do host/EC2 | **Humano/operador ou executor explicitamente autorizado com canal seguro** | Valores nunca entram em prompt, commit ou evidência. |
| Re-cifrar `CREDENTIALS_ENCRYPTION_KEY` e reindexar `PII_BLIND_INDEX_KEY` | **Humano autoriza; executor técnico pode operar scripts com segredos injetados localmente** | Exige runbook, snapshot, freeze e verify. |
| Decidir se segredo é dev-only ou produção | **Humano/segurança** | Define se é rotação comum ou incidente. |
| Fazer push/merge/deploy/alterar scanning do GitHub | **Humano + Tess/Silas conforme governança** | Fora do escopo desta contenção. |

## 8. Custos e riscos

### 8.1 Riscos de não agir

- Se 2375 estiver exposto: execução remota de comandos no daemon, leitura de env/volumes, criação de container privilegiado, acesso a Postgres/Redis/Meilisearch/MinIO/LiteLLM e possível movimento lateral na LAN.
- Credenciais históricas públicas ou expostas podem ser usadas para abuso de quota/custo, acesso a dados, falsificação de webhook, sessão/token forjado, decifragem de credenciais de integração e quebra de busca/dedup por PII.
- Incidente LGPD provável se PII/credenciais reais forem acessados; pode haver obrigação de avaliação e comunicação.
- RES-045-03 e PEND-027/C-04 permanecem abertos; ONDA-007 e release gate continuam bloqueados.
- A ausência de audit log do Docker significa que não há como provar não uso; a resposta deve assumir exposição.

### 8.2 Custos/riscos de agir

- Indisponibilidade temporária se a exposição for desligada sem SSH/túnel alternativo.
- Logout em massa ao rotacionar `BETTER_AUTH_SECRET`.
- Rejeição breve de webhooks durante R8 se o emissor não suportar transição.
- Complexidade e risco operacional em R3/R4: re-cifragem/reindexação podem corromper dados se executadas sem snapshot, freeze e verify.
- Quebra de integrações se algum consumidor não for localizado (app, workers, OpenWebUI, scripts, Codespace, EC2, estações de agentes).
- Custo de atualizar múltiplos ambientes e validar cada um.

Mitigações: contenção reversível primeiro; inventário antes de rotacionar; janela por credencial; snapshots; dry-run; validação positiva/negativa; comunicação prévia; execução humana com segredos fora do Git.

## 9. Critérios de aceite

1. **2375:** evidência de que IP não autorizado recebe `BLOQUEADO`/timeout; IP autorizado continua operando via `tcp://` temporário ou `ssh://`; portas de dados/serviços têm decisão equivalente ou risco aceito formal.
2. **R1:** chave Google antiga revogada e evidência de falha com ela; substituta configurada somente se ainda houver consumidor.
3. **R2–R8:** cada item tem status `rotacionado` ou `confirmado não reutilizado/não existente` com evidência de validação ±; nenhum valor em documentos.
4. **Governança:** handoffs/runbooks atualizados, `RES-045-03` e C-04/PEND-027 só marcados como resolvidos após evidência e autorização; auditoria independente do Agente 09 quando aplicável.
5. **Release:** NO-GO global permanece até os gates e deliberações; esta contenção não homologa produção.

## 10. Fontes consultadas

- `.agents/ESTADO_ATUAL.md`
- `.agents/MISSAO_ATIVA-ONDA-007.md`
- `.agents/MISSAO_ATIVA-DEVIN-20261204-IMPLEMENTACAO-P0P1.md`
- `.agents/handoffs/00-para-10-docker-2375-sem-autenticacao.md`
- `.agents/handoffs/15-para-00-rotacao-segredos-devstack-2375.md`
- `.agents/handoffs/99-para-00-pend179-triagem-e-waivers.md`
- `.agents/runs/2026-11-10-ordem01-docker-2375-contencao.md`
- `.agents/runs/20261130-agente99-pend179.md`
- `.agents/runs/20261201-onda-045-pendencias-residuais.md`
- `infrastructure/security/DOCKER-REMOTE-DAEMON.md`
- `infrastructure/security/apply-docker-2375-allowlist.ps1`
- `infrastructure/security/verify-docker-2375-restriction.sh`
- `docs/security/runbooks/ROTATE_DEVSTACK_EXPOSED_SECRETS.md`
- `docs/security/runbooks/ROTATE_BETTER_AUTH_SECRET.md`
- `docs/security/runbooks/ROTATE_CREDENTIALS_ENCRYPTION_KEY.md`
- `docs/security/runbooks/ROTATE_PII_BLIND_INDEX_KEY.md`
- `docs/security/runbooks/ROTATE_INBOUND_WEBHOOK_SECRETS.md`
- `docs/security/runbooks/ROTATE_GEMINI_API_KEY.md`
- `docs/deploy/README.md`
- `docs/operations/PRODUCTION_ARCHITECTURE.md`
- `docker-compose.yml`
- `docker-compose.postgres-local.yml`
- `docker-compose.services.yml`
- `docker-compose.opensource.yml`
- `scripts/test/prepare-integration-env.js`
- `package.json`
- `prisma.config.ts`
- `litellm-config.yaml`
- `C:\Users\Marcelo\Desktop\NEXUS-PRIME-DELIBERACOES.md`

## 11. Decisão solicitada ao humano

1. Autorizar execução local no host `192.168.0.116` do Passo 1 de contenção (allowlist) ou decidir contenção total/SSH conforme janela.
2. Nomear operador/responsável pela execução e pela comunicação de manutenção.
3. Aprovar a ordem R1→R8 ou ajustar prioridades após Passo 0/inventário.
4. Confirmar quais ambientes ainda consomem cada credencial e se algum item é produção.
5. Autorizar formalmente cada rotação, sem compartilhar valores por canais inseguros.
