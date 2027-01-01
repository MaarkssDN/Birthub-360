# Inventário de fontes de segredo (somente nomes)

> Item 10/15 da fila de 15 itens · MSG-20261214-0010 · Agente 98 SAFIRA
> Base: `main` @ `604368e5cab577d5831b2ed565a35be1f0af9072` · Data: 14/12/2026
> Custódia: Marcelo + Safira 98.
>
> **Regra dura:** este documento contém apenas **nomes** de variáveis e fontes.
> Nenhum valor de segredo foi lido para este inventário, impresso ou reproduzido.
> Achados de "valor presente" registram só arquivo + nome, para revisão de custódia.

## Método

Varredura somente-leitura de 6.118 arquivos `.ts/.tsx/.js/.mjs/.cjs/.yml/.yaml`,
extraindo apenas nomes:

- `process.env.X` e `import.meta.env.X` no código;
- `secrets.X` / `vars.X` em `.github/workflows/`;
- `${X}` em arquivos compose/charts;
- chaves de `.env.example` e `.env.test.example`, classificando o conteúdo apenas
  como vazio / placeholder / presente, sem reproduzir valores.

Classificação "segredo-like": nome contendo `SECRET`, `PASSWORD`, `TOKEN`, `KEY`,
`ENCRYPTION`, `PEPPER` ou `SALT`. É heurística de nome, não prova de sensibilidade.

## Contagens por fonte

| Fonte                                      | Nomes únicos               | Segredo-like | Config/identificador | Flag/número |
| ------------------------------------------ | -------------------------- | ------------ | -------------------- | ----------- |
| `.env.example`                             | 211 (216 linhas de chave)  | 64           | 72                   | 75          |
| Código (`process.env` + `import.meta.env`) | 256 (736 + 19 ocorrências) | 63           | 95                   | 98          |
| Compose/charts (`${}`)                     | 46                         | 28           | 13                   | 5           |
| GitHub Actions `secrets.`                  | 9                          | 7            | 2                    | 0           |
| GitHub Actions `vars.`                     | 5                          | —            | —                    | —           |
| `.env.test.example`                        | 21                         | —            | —                    | —           |

## GitHub Actions (nomes)

Secrets: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `GITHUB_TOKEN`,
`GROQ_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, `POSTMAN_API_KEY`,
`SONAR_HOST_URL`, `SONAR_TOKEN`.

Vars: `CLOUDFLARE_AI_MODEL`, `OPENROUTER_MODEL`, `SONAR_HOST_URL`,
`SONAR_ORGANIZATION`, `SONAR_PROJECT_KEY`.

**Duplicidade a sanear:** `SONAR_HOST_URL` existe como secret **e** como var.

## Estado atual relevante

- Infisical já está presente no repositório: serviço em
  `docker-compose.services.yml` e `docker-compose.postgres-local.yml`; nomes
  `INFISICAL_ENCRYPTION_KEY`, `INFISICAL_AUTH_SECRET` e `INFISICAL_TOKEN` no
  `.env.example`.
- `docs/security/SECRETS_MANAGER_MIGRATION.md` (103 linhas) descreve sync
  Infisical → Render e sequenciamento de `BETTER_AUTH_SECRET` /
  `CREDENTIALS_ENCRYPTION_KEY`, mas **não** cobre secret-zero, backup/restore,
  custódia Safira nem break-glass. Essa lacuna é coberta por
  `INFISICAL_SECRET_ZERO_SPEC.md` e
  `runbooks/INFISICAL_BACKUP_RESTORE_SINTETICO.md`.
- Proteções existentes: `.gitignore` bloqueia `.env*` exceto os dois arquivos
  `.example`; `.gitleaks.toml` + `.gitleaksignore` na raiz, com gitleaks
  referenciado em `.github/workflows/ci.yml`; `docs/security/` já contém política
  de rotação (`SECRET_ROTATION_POLICY.md`, `ROTACAO_SEGREDOS.md`), runbooks de
  rotação por segredo em `runbooks/` e relatório de auditoria
  (`SECRET_AUDIT_REPORT.md`).
- **BYOK:** a única menção encontrada está em skill de terceiros
  (`.agents/skills/vercel-optimize/...`). BYOK de cliente **não** está documentado
  como fonte de segredo neste repositório — lacuna registrada na spec.

## Achados e lacunas (só nomes e arquivos)

### 1. Valor presente em arquivo `.example` — revisão de custódia

30 nomes segredo-like no `.env.example` têm valor preenchido que não é placeholder
óbvio. Exemplos de nomes (valores **não** reproduzidos): `BETTER_AUTH_SECRET`,
`CREDENTIALS_ENCRYPTION_KEY`, `PII_BLIND_INDEX_KEY`, `INFISICAL_ENCRYPTION_KEY`,
`INFISICAL_AUTH_SECRET`, `VAULT_ROOT_TOKEN`, `LITELLM_MASTER_KEY`,
`N8N_ENCRYPTION_KEY`, `LANGFUSE_ENCRYPTION_KEY`, `GRAFANA_ADMIN_PASSWORD`,
`SUPERSET_SECRET_KEY` e outros 19.

Idem 5 nomes no `.env.test.example`: `CREDENTIALS_ENCRYPTION_KEY`,
`MEILI_MASTER_KEY`, `PII_BLIND_INDEX_KEY`, `PLATFORM_OPERATOR_TOKEN`,
`PUBLIC_LEAD_IP_HASH_SECRET`.

Podem ser defaults de desenvolvimento sintéticos — os valores **não** foram
verificados nesta missão (regra: só nomes). Cabe à custódia Marcelo + Safira
confirmar que são sintéticos; se algum for real, rotacionar é decisão **G7** do
Marcelo. Recomendação: substituir por placeholder vazio/óbvio nos `.example`.

### 2. Nomes usados no código sem constar no `.env.example`

153 nomes (inclui variáveis de plataforma CI/teste e possíveis falsos positivos de
regex, a triar); 34 são segredo-like, por exemplo: `JWT_SECRET`, `SESSION_SECRET`,
`REFRESH_TOKEN_SECRET`, `LGPD_SUBJECT_PEPPER_SECRET`, `OIDC_CLIENT_SECRET`,
`WEBHOOK_SIGNING_SECRET`, `ANTHROPIC_API_KEY`, `ELEVENLABS_API_KEY`,
`TWILIO_AUTH_TOKEN`, `TELEGRAM_BOT_TOKEN`, `S3_SECRET_KEY`, `POSTGRES_PASSWORD`,
`REDIS_PASSWORD`, `APP_DB_PASSWORD`, `MIGRATOR_DB_PASSWORD`.

Risco: quem provisiona um ambiente novo pelo `.env.example` não descobre esses
nomes. Recomendação: triar e documentar os reais no `.env.example` (sem valores).

### 3. Nomes no `.env.example` sem uso direto no código

108 nomes. Parte é de serviços do compose (esperado); parte pode ser legado a
podar após conferência por serviço.

### 4. Nomes duplicados no `.env.example`

5 nomes aparecem mais de uma vez: `STORAGE_ENDPOINT`, `STORAGE_BUCKET`,
`STORAGE_REGION`, `OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT`.
Recomendação: manter uma definição por nome.

## Fora do escopo deste inventário

- Nenhum cofre ou serviço externo de segredos foi acessado.
- Nenhum valor foi verificado, comparado ou rotacionado.
- Ativar o Infisical de verdade, migrar segredo real e confirmar/rotacionar os
  nomes do achado 1 são decisões **G7** do Marcelo, com custódia Safira.

## Revalidação MEFESTO 18/12/2026 (main viva `6bac264e…`)

Recontagem somente de nomes sobre a main viva, mesmo método heurístico:
`.env.example` 216 linhas de chave / 211 nomes únicos (5 duplicados, os
mesmos do §4); código 254 nomes únicos; compose/charts 40 nomes;
GitHub Actions 9 secrets e 5 vars (os mesmos nomes listados acima,
incluída a duplicidade `SONAR_HOST_URL` secret+var); `.env.test.example`
21 nomes. Diferenças de 1–2 nas contagens segredo-like são de método de
extração, sem mudança material dos achados. Nenhum valor foi lido.

**Dedup #895 × #917:** este PR é o veículo único do inventário de fontes
e da spec Infisical secret-zero. O #917 mantém só o conteúdo único dele
(classificação por tiers de custódia e decisão de Marcelo de 12/12/2026,
spec da `AUTH_TOKEN_INDEX_KEY` e revisão do desenho Bitrix), com
referência cruzada para cá em vez de duplicar inventário/spec.
