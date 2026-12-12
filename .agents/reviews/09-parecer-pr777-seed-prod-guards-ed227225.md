Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 14 Bia — guarda de produção nos scripts de seed/reset/admin (B-06, DEM-20261211-007) — PR #777 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/14-seed-prod-guards → main
Hash/Commit Auditado: ed227225170b1ba688e161807eab37ab3eac46ac (1 commit; merge-base 00d0a6cf8; 10 arquivos, +114/−3). Head lido pela API no início e no fim da auditoria: o mesmo. A `main` atual é 7f34e45d4.
Parecer: APROVADO

## Arquivos auditados (sha256, 16 primeiros hex)
- `scripts/lib/prodGuard.ts` (novo) — f7d64398891a3f22
- `tests/unit/scripts/prodGuard.test.ts` (novo) — 09865f805bd8311c
- `create_admin_user.ts` — 1319e12a49a33a1a
- `recreate-account.ts` — 44649a70fb05c333
- `scripts/clean-leads.ts` — 6f16ea6d1c956ad8
- `scripts/emergency-reset-all-passwords.ts` — 69c9f87cef34f349
- `scripts/seed-multi-cargo.ts` — 89a50898a95adecf
- `scripts/seed-team.ts` — 095dd60a54968478
- `scripts/seed-video-demo.ts` — f1c3ab61528f4874
- `scripts/seed.ts` — 4584e5411869cb41

## Verificações de Gate
- [x] Escopo: só scripts operacionais fora do runtime da aplicação e um teste; nenhum código de `src/`, schema ou workflow tocado.
- [x] Mérito: `assertProductionGuard` recusa `NODE_ENV=production` ou `DATABASE_URL`/`DIRECT_URL` em host gerenciado (RDS, Supabase, Neon, Azure, Cloud SQL, `prod-`/`.prod.`), salvo `ALLOW_PROD_SEED=<nome exato do script>`; valores genéricos (`1`, `true`) ou de outro script não liberam. A guarda é a primeira instrução de `main()` em cada script, antes de qualquer leitura ou escrita; em `recreate-account` e `seed-video-demo` o `.env` já foi carregado antes da chamada. Em `seed-multi-cargo` a guarda fica só no caminho de execução direta, e `runMultiCargoSeed()` exportada (usada por testes) não muda.
- [x] Segurança: a mensagem de erro mostra só o hostname, nunca usuário ou senha da URL (há teste). Em `scripts/seed.ts` o hash fixo foi trocado por bcrypt de 32 bytes aleatórios, nunca impressos; o nome ganhou `[DEMO-SYNTHETIC]`. Nenhum segredo novo no diff.
- [x] Testes: `vitest.unit.config.ts tests/unit/scripts` — 53 testes passam (5 novos do helper).

## CI do SHA (check-runs `filter=latest`)
- **Todos verdes:** `Central Birth Hub 360 / application gate` success (inclui unit, integração, Verify AI, build, smoke e E2E), `build` success, SonarQube, SonarCloud, Trivy (3), CodeQL (3), Semgrep, secret scan, dependency review (2), `validate-agent-rules`, RLS, SBOM, Visual Regression Gate. Visual Regression e os jobs manuais/semanais: skipped.

## Achados e Pendências
Nenhum achado OBRIGATÓRIO.

### OPCIONAL
- **O-1** A detecção de host é por lista de padrões (espelha `prisma/seed.ts`). Um banco de produção auto-hospedado com hostname próprio ou IP só é barrado se `NODE_ENV=production` estiver definido. Considerar uma variável de ambiente explícita de ambiente produtivo, ou documentar a limitação no cabeçalho do helper.
- **O-2** Ficaram fora da guarda outros scripts que escrevem em conta de usuário: `scripts/create-user-marcelin.ts`, `scripts/create-user-marcelin-all-roles.ts` e `scripts/delete-temp-audit-user.ts` (este apaga `User`). `seed_users.ts` tem guarda própria com semântica diferente (`ALLOW_PROD_SEED=true`), que este helper recusa de propósito. Vale um follow-up para cobrir os três e unificar `seed_users.ts`.
- **O-3** O teste manual relatado não chegou à guarda em `scripts/seed.ts` porque o script já quebra antes, ao instanciar `PrismaClient` sem adapter (relato do autor; não reproduzi). A guarda está na posição certa.

### DECISÃO HUMANA
- **D-1 (Marcelo)** O autor propõe **remover `scripts/seed.ts`** (quebrado e superado por `prisma/seed.ts`; referenciado só em `.semgrep.yml:34`). Apagar arquivo é decisão sua; este parecer não a toma.
- **D-2 (Marcelo)** Em produção, `emergency-reset-all-passwords` passa a exigir também `ALLOW_PROD_SEED=emergency-reset-all-passwords`, além da flag `--confirm-global-password-reset`. Isso endurece um procedimento de emergência; confirmar se o runbook precisa citar a nova variável.

## Decisão
**APROVADO** (commit ed227225170b1ba688e161807eab37ab3eac46ac): a guarda é correta, chamada antes de qualquer efeito, não vaza credencial, tem testes e o CI deste SHA está inteiro verde.

- Não executei nenhum script contra banco (nem local). Qualquer alteração depois deste SHA invalida a aprovação. Não autoriza merge (exige ordem expressa do Marcelo).
