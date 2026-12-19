Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 96 Nera — rehash Argon2id no login, alerta de SMTP e núcleo da rotação do token de operador (DEM-20261211-012) — PR #784 (draft) — **atualização com a main** (merge de origin/main feito pelo agente 00)
Runtime do Avaliado: não informado (commit de merge com autor "Claude")
Onda/Branch: agente/96-auth-hardening → main
Hash/Commit Auditado: 005137708abf95e19fda37b3250005c609e38362 (commit de merge; pais 67391d54ab361a5dae9bba7a46c18f0f1599585d = SHA aprovado antes e e87fff13fc5048dc61117d7600ec4abdd4aca344 = main com o #790). Head lido em `refs/pull/784/head` no início e no fim: o mesmo.
Parecer anterior: `.agents/reviews/09-parecer-pr784-auth-hardening-67391d54.md` (APROVADO no SHA 67391d54, merge-base 00d0a6cf8)
Parecer: APROVADO (herdado; condição: `application gate` verde neste SHA)

## O que foi verificado
- [x] Pais do commit: `git log -1 --format=%P 00513770` = `67391d54ab361a5dae9bba7a46c18f0f1599585d e87fff13fc5048dc61117d7600ec4abdd4aca344`. Os dois pais são exatamente o SHA aprovado e a `main` atual.
- [x] Merge sem resolução manual: `git merge-tree --write-tree 67391d54 e87fff13` devolve a árvore `533a0786a6136420450ed6caeaff00547f81d995`, idêntica à árvore de `00513770` (sem conflito, exit 0).
- [x] Patch do PR inalterado: `git diff <merge-base> <head>` antes (merge-base 00d0a6cf8) e agora (merge-base e87fff13) é byte a byte o mesmo, inclusive as linhas `index` dos blobs (patch-id db80e6bfebbc; 17 arquivos, +690/−20). Nenhum arquivo do PR foi tocado pela `main` entre 00d0a6cf8 e e87fff13.
- [x] Interação com o que entrou na `main` (#746, #769, #773, #786, #788, #790): nenhum arquivo em comum com o PR. Nada de `src/lib/auth*`, `better-auth` ou hash de senha mudou na `main`.

## CI do SHA (check-runs `filter=latest`, lido às 06:19 UTC de 12/12)
- Todos os checks ainda em fila ou rodando. Nada concluído com falha até agora. Não esperei o `application gate` (~60 min).

## Achados e Pendências
Nenhum achado novo. Valem os achados OPCIONAIS e as DECISÕES HUMANAS do parecer anterior, sem mudança.

## Decisão
**APROVADO** (commit 005137708abf95e19fda37b3250005c609e38362), herdando o veredito e as condições de `09-parecer-pr784-auth-hardening-67391d54.md`, porque o merge só trouxe a `main` e o patch do PR é o mesmo já auditado. Condições:
- Herdadas: O-1 (recomendado fortemente) — chamar `verifyPasswordHash` antes do `updateMany` do rehash. O-2 (handoff 96→22/98/20/90 da rotação) e O-3 seguem abertos. D-1 — a autorização do Marcelo para a DEM-012 citada no PR continua NÃO VERIFICÁVEL por mim.
- **Nova:** o `Central Birth Hub 360 / application gate` deste SHA tem de terminar verde. Com o #790 na `main`, uma queda do Groq por cota deve cair no OpenRouter/Workers AI; se o "Verify AI" ainda falhar, ou qualquer outro passo falhar, este parecer não vale até nova auditoria.
- Integração/e2e não rodados localmente (sem Postgres; ficam para o CI). Qualquer alteração depois deste SHA invalida a aprovação. Não autoriza merge (exige ordem expressa do Marcelo).
