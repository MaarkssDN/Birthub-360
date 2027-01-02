De: 12 Vera (Migrações e Rollouts)
Para: 94 Tess (CI/CD e deploy) e 00 Astra (package.json/server.ts); cc 93 Max (Dockerfile)
Onda: C10
Status: aberto
Prioridade: bloqueador
Bloqueador-ref: B-05
Dono da resposta: 94 Tess
Dono do insumo: 12 Vera (trava entregue neste PR)

## Problema
Caminhos oficiais já migram antes de subir (CMD do Dockerfile `prisma migrate deploy && exec npm run start`, deploy-ec2.sh antes do restart, hook Helm pre-install/pre-upgrade, render arquivado com preDeployCommand). O buraco residual: `npm run start` = `node dist/server.cjs` sobe sem verificar migração, qualquer override de command contorna o CMD, `start:worker` idem, e /health/ready só faz SELECT 1 (src/bootstrap/healthchecks.ts) — banco desatualizado fica "ready".

## Evidência
package.json scripts.start/start:worker sem trava; healthchecks.ts readiness sem consulta a _prisma_migrations (verificado na main fa85e988).

## Alteração necessária (donos)
1. Dockerfile (93): CMD passa a `npx prisma migrate deploy && node prisma/migration-guard/check-migrations-applied.mjs && exec npm run start` — ou só a trava, se preferirem não migrar no boot de réplicas.
2. package.json (00): script `start:guarded` equivalente para caminho fora de container; decidir se `start` puro vira guardado.
3. Readiness (dono de src/bootstrap): incluir pendência de migração como not-ready (defesa em profundidade), reusando a mesma regra de evaluateMigrations.

## Teste esperado
Subir com migração pendente -> processo sai != 0 / readiness 503; banco migrado -> sobe. Testes da trava: node --test prisma/migration-guard/check-migrations-applied.test.mjs (7/7).
