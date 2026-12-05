# PARECER 09 — SILAS — AUDITORIA COMPARATIVA AOC · D2

**Auditor:** Agente 09 — Silas (auditoria independente, sem autoria nos artefatos comparados)
**Data:** 2026-11-29
**Escopo autorizado:** missão D2 do Orquestrador Humano — comparação SOMENTE LEITURA, controle a controle, entre `origin/main` e a candidata local do AOC.
**SHAs comparados:**
- Remoto: `18b20652407bc96546adfdfdce8eae8d0f6e3d22` (`origin/main`)
- Local: `c2c5811e3986ba9205c7e722e84ad2c7e94b508b` (`candidata/p0-consolidada`)

## 1. Método e limites

- Auditoria executada apenas com leitura de objetos Git: `git show`, `git grep`, `git ls-tree`, `git log`, `git merge-base`, `git rev-list`.
- Nenhum arquivo do repo AOC foi criado, alterado, commitado ou removido; nenhuma ref foi modificada.
- Linhagens confirmadas como não relacionadas: `git merge-base 18b2065 c2c5811` não retornou ancestral comum (exit 1); `git rev-list --count` → remoto 12, local 10.
- Este parecer **não aprova** `c2c5811` nem `18b2065`; ele apenas classifica cobertura funcional dos nove controles pedidos na D2.

## 2. Tabela comparativa controle × categoria × evidência

| # | Controle | Categoria | Evidência no remoto `18b2065` | Evidência no local `c2c5811` | Leitura do auditor |
|---|---|---|---|---|---|
| 1 | Autenticação | **DIFERENTE** | Sessão opaca Bearer/cookie resolvida no servidor: `src/server/auth/requireAuth.ts:101-146`; middleware único `src/server/auth/middleware.ts:30-49`; contrato declara “Não há JWT” em `src/server/auth/README.md:21`; guard aplicado a `/api` em `src/server/auth/guard.ts:16-27`. | Token HMAC-SHA256 próprio `b360.<payload>.<sig>`: `src/server/auth.ts:47-89`; guard global `/api` com rate limit em `server.ts:137-138`; emissão fora de banda em `scripts/issue-token.ts:40-42`. | Ambos autenticam, mas com modelos materialmente diferentes: remoto usa sessão opaca stateful/`SessionStore`; local usa token HMAC stateless + revogação externa. Não são equivalentes. |
| 2 | RBAC / deny-by-default | **EXISTE NO REMOTO** | Matriz única rota×papel com apenas `GET /api/health` e `GET /api/ready` públicas: `src/server/auth/matrix.ts:17-90`; guard nega `/api` não pública sem sessão: `src/server/auth/guard.ts:16-27`; roles aplicadas por rota em `src/server/auth/routes.ts:35-47` e `src/server/auth/middleware.ts:53-67`. | Guard global `/api` em `server.ts:137-138`; `requireRole` por rota em `src/server/auth.ts:207-221` e usos como `server.ts:161,293,659,751,889,926`. | O remoto cobre o essencial de autenticação + RBAC deny-by-default, com matriz centralizada mais forte que a RBAC local distribuída por rota. Os modelos de papel diferem (`viewer/operator/admin` × `ORQUESTRADOR_HUMANO/AGENTE_OPERACIONAL/MOTOR_AUTOMACAO/SERVICO_IA`), mas o controle pedido existe. |
| 3 | Revogação de token | **DIFERENTE** | `SessionStore.revoke(sessionId)` existe: `src/server/auth/sessionStore.ts:51-55,104-114`; `requireAuth` rejeita `revokedAt`: `src/server/auth/requireAuth.ts:114-117`; único endpoint é `DELETE /api/session`, que revoga a própria sessão: `src/server/auth/routes.ts:78-82`; implementação default em memória: `src/server/auth/security.ts:16`. | Store persistente `revoked-credentials.json` com revogação por `jti` e por `sub`: `src/server/auth.ts:97-150`; endpoint humano `POST /api/auth/revoke`: `server.ts:926-957`; testes negativos em `src/server/p0.hardening.test.ts:93-120`. | Remoto revoga sessão corrente apenas; não há revogação administrativa de credencial/token arbitrário. Local revoga token por `jti`/`sub` de forma persistente, mas com riscos próprios de single-instance/sem pruning/sem lock. |
| 4 | jti (JWT ID) | **SÓ NO LOCAL** | `git grep -n 'jti' 18b2065 -- src server.ts test` → sem ocorrências; README declara explicitamente “Não há JWT” (`src/server/auth/README.md:21`). | Claim `jti` obrigatória: `src/server/auth.ts:21,62,84`; revogação consulta `store.jtis[claims.jti]`: `src/server/auth.ts:133`; API aceita `jti` ou `sub`: `server.ts:929-953`. | O mecanismo `jti` é exclusivo do token HMAC local. No remoto, a sessão opaca não possui `jti`. |
| 5 | Evidência server-stamped | **SÓ NO LOCAL** | `git grep -n 'preflightEvidence' 18b2065` e `git grep -n 'recordedBy' 18b2065` → sem ocorrências; remoto tem campos derivados do `AuthContext` em `src/server/auth/auditLog.ts:48-56,82-87`, mas não evidência de preflight carimbada. | `stampEvidence` valida `observedAt` e sobrescreve `recordedBy`/`recordedRole` com identidade do token: `server.ts:85-106`; evidências são anexadas e habilitam checks: `server.ts:361-378`; schema em `src/shared/contracts.ts:235-242`; teste de não-forja em `src/server/p0.hardening.test.ts:168-178`. | O controle específico de evidência server-stamped existe apenas no local. O remoto tem carimbo server-side de autoria de audit subject, mas isso não equivale a evidência de preflight. |
| 6 | Autorização por objeto | **DIFERENTE** | Objeto `AuditSubject` com leitura restrita a próprio `userId`+`tenantId`: `src/server/auth/auditLog.ts:61-66`; aprovação exige mesmo tenant e auditor ≠ autor, mas qualquer `admin` humano do tenant pode aprovar: `src/server/auth/auditLog.ts:69-89`. Não há rotas de missão/checklist/audit no remoto. | Matriz por ação/objeto em transição de missão: `server.ts:322-335`; gate SHA em `server.ts:401-418`; checklist vinculado a missão: `server.ts:574-599`; criação/veredito de auditoria com vínculo à missão: `server.ts:659-743,751-838`. | Ambos têm alguma autorização por objeto, mas o remoto é muito mais estreito e semanticamente diferente: cobre apenas audit subjects em memória; o local cobre missões, checklists e audit records do domínio AOC. |
| 7 | Veredito vinculado ao auditor designado | **SÓ NO LOCAL** | Aprovação de audit subject usa `AuthContext.userId` e rejeita autoaprovação: `src/server/auth/auditLog.ts:69-89`; README confirma que “o auditor de uma aprovação é `AuthContext.userId`” e que admin do mesmo tenant, diferente do autor, aprova: `src/server/auth/README.md:58,72,76`. Não há `auditorAgentId` designado por missão. | Veredito exige `actor.sub === mission.auditorAgentId`, `audit.responsibleAuditorId === mission.auditorAgentId`, agente cadastrado e não-executor: `server.ts:776-804`; validação de domínio em `src/domain/operationsEngine.ts:107-161`; testes de não-designado → 403 e `approvedSha` nulo em `src/server/p0.hardening.test.ts:289-345,382-391`. | O vínculo ao auditor designado da missão é exclusivo do local. No remoto, “auditor” é apenas admin humano independente do autor, sem designação prévia por objeto/missão. |
| 8 | `POST /api/audits` | **SÓ NO LOCAL** | `git grep -n '/api/audits' 18b2065` → sem ocorrências; `git grep` também não encontra `CreateAuditInputSchema`, `AuditRecord`, `auditedSha` ou `responsibleAuditorId`; matriz remota tem apenas `/api/audit-subjects*`: `src/server/auth/matrix.ts:50-73`; handlers em `src/server/auth/routes.ts:84-98`. | Rota `POST /api/audits` cria `AuditRecord` com `originalExecutorId`/`responsibleAuditorId` derivados da missão e binding `auditedSha === currentHeadSha`: `server.ts:659-743`; input validado por `CreateAuditInputSchema`: `src/shared/contracts.ts:458-480`. | O endpoint de criação de `AuditRecord` do P0 local não existe no remoto. `/api/audit-subjects` é um mecanismo distinto e mínimo, não equivalente. |
| 9 | Parada de emergência persistida | **DIFERENTE** | `MemoryKillSwitch` é o default: `src/server/auth/killSwitch.ts:21-47` e `src/server/auth/security.ts:17`; existe `SqliteKillSwitch` persistente/fail-closed, mas é classe optativa: `src/server/auth/killSwitch.ts:60-102`; `createApp` usa `createAppSecurity()` default: `src/server/app.ts:85-92`; README declara kill switch em memória e persistência fora do PR: `src/server/auth/README.md:78,97-98`. | `POST /api/governance/kill-switch` grava `globalAutomationSuspended`, motivo e audit log, depois `saveDatabase(db)`: `server.ts:889-921`; persistência JSON atômica em `src/server/db.ts:1146-1154`; campos no contrato em `src/shared/contracts.ts:560-561`. | Ambos têm parada de emergência, mas a persistência operacional difere: local persiste no DB JSON principal; remoto só persiste se `SqliteKillSwitch` for injetado/provisionado — o default ativo é memória. |

## 3. Conclusão direta para a pergunta da D1

**O remoto cobre o núcleo básico de autenticação e RBAC deny-by-default, mas NÃO cobre o conjunto P0 essencial auditado na D2.**

- Para “auth/RBAC básico”: **SIM, existe no remoto** (`18b2065`), com matriz centralizada e guard fail-closed.
- Para os controles P0 consolidados listados na missão — revogação de token/jti, evidência server-stamped, autorização por objeto do domínio, veredito vinculado ao auditor designado, `POST /api/audits` e parada de emergência efetivamente persistida — **NÃO, o remoto não cobre o essencial**.

Portanto, se a D1 exigir equivalência ao P0 local consolidado, a resposta é **PARAR e reportar**: o remoto não é substituto funcional do `c2c5811`.

## 4. Riscos e gaps identificados

1. **Arquiteturas não equivalentes:** remoto é scaffold/API mínima com sessão opaca e audit subjects em memória; local é AOC completo com missões, evidências, audits, checklists e kill switch persistido em JSON.
2. **Stores remotos pendentes:** `MemorySessionStore`, `MemoryAuditLog` e `MemoryKillSwitch` são default; README remoto declara persistência D1 fora do PR (`src/server/auth/README.md:38-46,97-98`).
3. **Aprovação remota mais fraca:** qualquer `admin` humano do mesmo tenant, diferente do autor, aprova audit subject (`src/server/auth/auditLog.ts:69-89`); não há auditor designado, SHA auditado, `AuditRecord` ou gate de etapa.
4. **`jti`/revogação de credencial ausentes no remoto:** revogação é só da sessão corrente via `DELETE /api/session`; não há endpoint administrativo por `jti`/`sub`.
5. **Discrepância documental no remoto:** o commit `2d45f9c` anuncia “persist emergency stop”, mas no SHA auditado `18b2065` o default operacional continua `MemoryKillSwitch`; `SqliteKillSwitch` existe apenas como implementação optativa/testada, sem bootstrap que a injete.
6. **Risco local herdado — parada de emergência:** o kill switch local persiste em `b360-aoc-db.json`, mas `loadDatabase` semeia/recria estado em arquivo ausente ou corrompido (`src/server/db.ts:1110-1143`), podendo reiniciar com `globalAutomationSuspended=false`; `saveDatabase` usa rename atômico, mas sem `fsync` explícito (`src/server/db.ts:1146-1154`).
7. **Risco local herdado — revogação:** store JSON por instância, sem pruning, sem lock e sem replicação multi-instância (`src/server/auth.ts:97-150`), conforme T03 da ONDA-019.
8. **Risco local herdado — tokens legados:** tokens sem `jti` são rejeitados (`src/server/auth.ts:84`), o que pode derrubar sessões antigas; decisão humana pendente registrada nos relatórios anteriores.

## 5. Recomendação — sem executar portagem

- **Não tratar `18b2065` como equivalente ao P0 local.** Se o critério da D1 for o P0 consolidado da D2, o remoto é insuficiente e a deliberação de linhagem deve preceder qualquer integração.
- Se a linhagem **local** for confirmada como canônica, o remoto não substitui `c2c5811`; ainda falta a auditoria independente real do SHA candidato.
- Se a linhagem **remota** for confirmada como canônica, será necessário portar para a arquitetura remota, no mínimo: modelo de credencial/revogação adotado, `jti` ou equivalente, evidência server-stamped, autorização por objeto do domínio, veredito vinculado ao auditor designado, `POST /api/audits` com binding SHA↔HEAD e parada de emergência persistida efetivamente ligada ao bootstrap.
- Candidatos do remoto que podem ser aproveitados em uma futura reconciliação: matriz centralizada rota×papel/deny-by-default, sessão opaca com tenant e `actorKind` verificado, e `SqliteKillSwitch` fail-closed — desde que ligados ao bootstrap e cobertos por persistência real.

## 6. Veredito

**COMPARATIVO CONCLUÍDO — REMOTO INSUFICIENTE PARA EQUIVALÊNCIA AO P0 LOCAL.**  
O remoto possui autenticação e RBAC deny-by-default, mas carece dos controles 3–9 na forma exigida pelo P0 consolidado.  
Nenhuma escrita foi feita no AOC; este parecer é evidência para deliberação humana, não autorização de merge, portagem ou release.
