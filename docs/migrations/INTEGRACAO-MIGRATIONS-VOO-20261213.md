# Integração simulada das migrations em voo — Vera 12, 2026-12-13

Base: main `a3ae71310` + lote drift/higiene `42aef7dc` (branch `agente/12-integracao-migrations-voo`, clone `vera-prova-migrations/repo`, lock `prisma/migrations`).

Método: cópia temporária das 7 pastas de migration das frentes em voo para a árvore de integração, gate de higiene/segurança executado sobre o conjunto, cópias removidas em seguida (nenhuma migration de outro agente commitada aqui). PostgreSQL local NÃO EXECUTADO: VM sem PostgreSQL instalado e sem listas apt; prova de `migrate deploy`/drift fica para o CI de cada PR.

## Frentes e timestamps

| Timestamp      | Migration                       | Frente             | Head conferido |
| -------------- | ------------------------------- | ------------------ | -------------- |
| 20261212120000 | team_invite                     | Nera 96            | 33dc86c7       |
| 20261212130000 | two_factor_mfa                  | Nera 96            | 33dc86c7       |
| 20261212210000 | cadence_default_playbook_unique | Lola 44            | cee0c44e       |
| 20261212220000 | lead_scanner_indexes            | Cora 16            | 59ef920e       |
| 20261212233000 | session_token_hash              | Pietro 11 (34b M1) | b2b7b986       |
| 20261213010000 | notification_preferences        | Kiko 66            | 9261eb85       |
| 20261213020000 | dedup_journal_alias_ignore_e164 | Jade 48            | 38b7b1cc       |

## Resultado

- Gate `check-migration-safety.ts` sobre 171 migrations (164 da main + 7 em voo): **exit 0** — sem timestamp duplicado novo, sem nome fora do padrão, sem vazia nova, sem destrutiva sem bloco de rollback.
- Ordem de aplicação é a ordem lexicográfica acima; nenhuma migration depende de objeto criado por outra do conjunto (tabelas/colunas disjuntas: TeamInvite/twoFactor, CadenceSequence, Lead, session, NotificationPreference, Dedup*/Contact), então a ordem de merge entre elas não quebra o `migrate deploy` — só o timestamp precisa continuar único se a main ganhar migration nova no meio.
- Ressalvas já registradas por frente seguem valendo (lock SHARE Cora/Lola, IF NOT EXISTS Kiko/Lola, preflight de rollout Pietro itens 16/17 fora deste conjunto).
