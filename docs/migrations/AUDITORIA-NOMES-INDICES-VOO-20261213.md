# Auditoria de nomes de índices × schema — 7 migrations em voo — Vera 12, 2026-12-13

Método: extração de todo `CREATE [UNIQUE] INDEX` das 7 migrations em voo e confronto com os `map:` do `schema.prisma` de cada clone. Sem PostgreSQL local nesta VM; a prova de drift é o CI de cada PR com o passo bloqueante.

## Resultado por frente

- **Nera** (`TeamInvite_tokenHash_key`, `TeamInvite_organizationId_createdAt_idx`, `TeamInvite_organizationId_email_idx`, `twoFactor_userId_idx`): nomes default do Prisma, sem `map:` necessário. Conforme.
- **Cora** (`Lead_followup_scan_idx` mapeado; `Lead_status_updatedAt_idx` default): conforme.
- **Pietro M1** (`session_tokenHash_key` default de `tokenHash @unique` em model mapeado `session`): conforme.
- **Jade** (14 índices, todos com `map:` idêntico no schema): conforme.
- **Lola** (`CadenceSequence_org_default_name_active_unique`, parcial, só comentário no schema): precedente direto na main — `CadenceRun_leadId_active_unique` também é parcial sem representação no schema e a prova viva de drift sobre a main `1bc90888` retornou "No difference detected", ou seja, o `migrate diff` ignora índice parcial fora do schema. Risco baixo; confirmar no CI do PR.
- **Kiko** (`..._kind_key` e `..._channel_idx` mapeados; parcial `..._geral_key` só comentário): o parcial segue o precedente acima, mas o `@@index([organizationId, userId, channel], map: "NotificationPreference_org_user_channel_idx")` plano declara um índice não-único que **não existe** no banco (existe o parcial único com outro nome) — o diff pode propor criá-lo. É o único ponto a observar no primeiro CI: se acusar, a correção é remover o `@@index` plano e manter só o comentário do parcial (padrão Lola/CadenceRun), não afrouxar o gate.
