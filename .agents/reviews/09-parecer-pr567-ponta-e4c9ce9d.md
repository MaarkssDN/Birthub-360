Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 00 Astra (commit de integração "fix(checks-567)", conteúdo do commit local 690aba47) — PR #567
Runtime do Avaliado: não informado
Onda/Branch: integracao/consolidacao-final
Hash/Commit Auditado: e4c9ce9dcd3ee2ed3df24ea562dffc60192a957c (escopo: git diff 8a427423..e4c9ce9dc, 5 arquivos, +152/−32). Complementa o parecer de 8a427423 (`09-parecer-pr567-ponta-8a427423.md`, commit 99913b934).

## Arquivos auditados (sha256, 16 primeiros hex)
- `src/features/automations/services/smart-lead-router.service.ts` — efed411eb64b4cbf
- `src/features/knowledge/htmlText.ts` — 151f65b3f1220b73
- `src/features/prospecting/services/enrichment/webScraper.service.ts` — e95e033c125a86e3
- `src/features/social-selling/server/socialSellingApproach.service.ts` — 00322f0f19b91e74
- `src/features/team/services/team.service.ts` — 7d8346081316edfc

## Verificações de Gate
- [x] P1-P4: o commit fecha 9 alertas CodeQL e um erro de formatação; mudanças confinadas a esses arquivos. Em `webScraper.service.ts` o JSDoc `/** Timeout do crawler HTTP leve (ms). */` foi substituído pelo bloco novo e a constante `SCRAPE_HTTP_TIMEOUT_MS` ficou sem comentário (nit, OPCIONAL).
- [~] Propriedade: tocados arquivos de domínios de prospecção, social-selling, automações, team e knowledge, sem handoff visível no commit. Autorização do 00 não verificável — INFO.
- [x] Segurança/LGPD/Tenancy: nenhuma regressão de tenancy/LGPD; correções de segurança verificadas abaixo.
- [ ] Evidências: unit/integração/E2E/build verdes no CI; **gates de PR ainda vermelhos** (application gate por advisories de dependência, CodeQL por 3 alertas, Schemathesis). Ver F-1 a F-5.

## Evidências reproduzidas (auditor)
- Checkout detached em e4c9ce9dc. `npx tsc --noEmit` → exit 0, 0 erros.
- `npm run format:check` → exit 0 (confirma o fix de `htmlText.ts`); `npm run lint` → exit 0 (1538 warnings pré-existentes, 0 erros). `npx biome lint` nos 5 arquivos → sem erros.
- `vitest run -c vitest.unit.config.ts` em `src/features/{prospecting,knowledge,team,social-selling,automations}` + `tests/unit/features/team` → 58 arquivos / 560 testes passam.
- Sondas próprias sobre `webScraper` (arquivo temporário, removido; nada commitado):
  - Equivalência `sanitizeAndTruncateHtml` novo × regex antiga em 7 documentos bem formados (script/style/nav/footer/svg/iframe, atributos com aspas simples e duplas, tags em maiúsculas) → idêntico.
  - Vetores que a regex antiga deixava passar (`<script >…</script >`, `</script\n>`, `>` dentro de atributo `alt=">"`, `<scr<script>ipt>`) → agora removidos.
  - Desempenho: `'<'×200000`, `'<a "'×50000`, `'<script>'×50000`, `'<script '×50000`, `'<!--'×50000`, `'<a b="'×50000+'>'` → todos < 1,5 s (linear).
  - Links sociais (via `scrapeWebsite` com `safeFetch` mockado): `evil.com/?linkedin.com/company/x`, `linkedin.com.evil.com/company/x`, `box.com/x` e `javascript:…` rejeitados; `www.linkedin.com/company/acme`, `x.com/acme`, `instagram.com/acme` e `//facebook.com/acme` aceitos.
  - E-mails: `a@example.com`, `c@sub.example.com`, `e@x.png`, `f@EXAMPLE.COM` filtrados; `b@example.com.br` e `d@real.com.br` mantidos.
  - Texto com HTML malformado (resultado novo × antigo): `<p class="x>texto visível</p> fim` → `""` × `"texto visível fim"`; `<!-- it's a comment --> texto depois` → `""` × `"texto depois"`; `<b>a < b e c > d</b>` e `<a href=x>link</a> resto` → iguais.
- CI de e4c9ce9dc (`gh api …/check-runs`, consultado após conclusão): CodeQL/javascript-typescript e python OK; Semgrep, SonarQube/SonarCloud, Trivy, RLS, Migration safety, Visual, Android quality gate OK. No job "application gate": unit 1087 arquivos / 9143 testes (igual ao meu resultado em 8a427423), integração 123 arquivos / 856 testes (2 skipped), E2E 164 passam, `vite build` OK. **Falhas: "application gate" (step `security:audit-waivers`), "build" (consolida o anterior), "CodeQL" (3 alertas) e "Schemathesis — fuzz do OpenAPI contra app de teste".**
- Anotações do check "CodeQL" em e4c9ce9dc: restam `google.routes.ts:46` (×2) e `LLMGateway.ts:175`. **Os 9 alertas que o commit se propôs a corrigir não aparecem mais** (webScraper:104/131/218/219/220, team.service:85, smart-lead-router:75, socialSellingApproach:56).
- NÃO EXECUTADO por mim: integração/E2E (usei o log do CI), Schemathesis local, UI do code scanning (403).

## Correção ao meu parecer anterior (8a427423)
O "application gate" de 8a427423 falhou em `npm run format:check` por causa de `src/features/knowledge/htmlText.ts` (arquivo do lote 73/Numa que eu havia auditado em 500b5272). Meu parecer anterior rodou `biome lint`, não `format:check`, e portanto **não** detectou isso; o commit e4c9ce9dc corrige. Registrado para rastreabilidade: nos próximos pareceres incluo `npm run format:check` no gate local.

## Resultado por arquivo
- **`smart-lead-router.service.ts` — CORRETO.** O system prompt passa a ser 100% estático; segmento/porte continuam chegando ao modelo no `HumanMessage` (JSON do lead), então não há perda de informação. Alerta fechado (CI).
- **`socialSellingApproach.service.ts` — CORRETO.** `channel` e `tone` só entram no system prompt se forem literais da allowlist, e as allowlists coincidem exatamente com os tipos `SocialSellingChannel`/`SocialSellingTone` (nenhum valor legítimo é rebaixado). `company/role/segment/trigger` já estavam no `userPrompt`. Alerta fechado (CI).
- **`team.service.ts` (`generateTempPassword`) — CORRETO.** Amostragem por rejeição com `limit = floor(256/58)*58 = 232`; bytes ≥ 232 descartados; 12 caracteres do mesmo alfabeto e o mesmo sufixo `!A1`. Elimina o viés de módulo. Alerta fechado (CI). OPCIONAL: sem teste do invariante (comprimento/alfabeto).
- **`htmlText.ts` — CORRETO** (apenas formatação; elimina a falha de `format:check`).
- **`webScraper.service.ts` — correção de segurança real, mas com regressão funcional (F-1).** `isSocialLink` (host exato/subdomínio + prefixo de path sobre URL parseada) e o filtro de e-mail por domínio exato são corretos e fecham 5 alertas. O novo `stripHtmlToText` remove os vetores de bypass do filtro por regex, é linear e equivale ao antigo em HTML bem formado, **porém descarta todo o texto restante da página** quando há uma aspa não pareada dentro de uma tag ou de um comentário.

## Achados e Pendências

**F-1 — OBRIGATÓRIO (autor do commit / dono do domínio de prospecção) — `stripHtmlToText` perde conteúdo em comentário com apóstrofo ou aspa não pareada.**
Comportamento reproduzido: `'<!-- it\'s a comment --> texto depois'` → `""` (antes: `"texto depois"`); `'<p class="x>texto visível</p> fim'` → `""` (antes: `"texto visível fim"`). `skipTag` trata `'`/`"` como abertura de string em qualquer `<…>`, inclusive em comentários HTML (`<!-- … -->`), declarações (`<!DOCTYPE …>`, `<?xml …?>`) e CDATA; se a aspa nunca fecha, o scanner devolve `n` e o restante do documento some. Comentário com apóstrofo ("don't", "it's", "l'équipe") é comum em páginas reais. Consequência: `sanitizedTextSnippet` vazio ou truncado e e-mails/telefones do restante da página deixam de ser extraídos (`extractContacts` roda sobre esse texto) — enriquecimento incompleto sem erro visível. Correção esperada: tratar `<!--` até `-->` (e `<!`/`<?` até o primeiro `>`) sem rastrear aspas, e limitar o rastreio de aspas a tags de elemento; adicionar teste de regressão com esses casos. A propriedade de segurança (não deixar `<script>` passar) deve ser mantida; os vetores acima já estão corretos.

**F-2 — OBRIGATÓRIO — não há testes para o código novo.** O commit acrescenta `isSocialLink`, `stripHtmlToText` e a amostragem por rejeição sem nenhum teste (a contagem de testes unitários no CI é idêntica à de 8a427423: 9143). AGENTS §32 exige testes de caminho feliz e de falha. Mínimo: links sociais (aceitos/rejeitados), bypass de `<script >`, comentário com apóstrofo (F-1), e-mail `example.com.br`, e o invariante do `generateTempPassword`.

**F-3 — OPCIONAL — `isSocialLink`: `https://www.linkedin.com/company` (sem barra final) deixou de ser aceito** (o prefixo exigido é `/company/`); antes `includes('linkedin.com/company')` o aceitava. Impacto baixo; ajustar prefixos para `/company` e `/in` com fronteira de segmento se quiserem preservar o comportamento.

**F-4 — BLOQUEIO REAL (externo ao PR) / DECISÃO HUMANA — "application gate" falha em `security:audit-waivers`.** Log do CI: "2 achado(s) HIGH/CRITICAL sem waiver ativo: exceljs (GHSA-C6WH-W8C3-CV3G, GHSA-2756-J7RR-9464); unzipper (GHSA-2756-J7RR-9464)". O delta não toca `package.json`/lockfile/`docs/security`; em 8a427423 esse step passou, ou seja, o advisory é novo no banco do `npm audit`. Resolver exige waiver em `docs/security/AUDIT_WAIVERS.md` (dono/motivo/reavaliação) **ou** atualização de dependência (`package.json`/lockfile exigem aprovação do 00 — AGENTS §15). Fora do escopo de correção deste auditor.

**F-5 — estado dos achados do parecer anterior em e4c9ce9dc.**
- **E-1 (step dedicado da Tess) — NÃO RESOLVIDO.** O delta não toca workflow; o log do CI repete `QUERY /auth/sign-out` → 404 (ST204) e `DELETE /auth-extra/sessions/{id}` com "returned only 401".
- **E-2/E-3 — NÃO RESOLVIDOS.** Schemathesis principal: ST101 = 21, ST103 = 37, ST108 = 3+1, ST202 = 118, ST201 = 275, ST204 = 114; "Authentication failed: 282 operações" (era 287). Novo neste run: `Network Error` em `POST /contacts/{id}/enrich` e `POST /companies/{id}/enrich` ("Read timed out after 10 seconds"); causa não estabelecida (as rotas chamam o scraper com timeout de 8 s HTTP + 12 s Playwright; não consegui atribuir ao delta e o job não repete em todo run). A contagem de ST101 varia por seed entre runs.
- **E-4 (CodeQL) — PARCIALMENTE RESOLVIDO.** 12 → 3 alertas. Restam:
  - `LLMGateway.ts:175` (system-prompt-injection): risco residual declarado; dispensa é **DECISÃO HUMANA** após a verificação de quem grava a instrução (Nera/96).
  - `google.routes.ts:46` ×2 ("User-controlled bypass of security check"): a linha é só a checagem de presença de `code`/`state` (`!code || typeof code !== 'string' || !state …`). A verificação de segurança real é `verifyState`, que valida o `state` por HMAC-SHA256 com `BETTER_AUTH_SECRET`, comparação `timingSafeEqual` e amarração ao `organizationId` da sessão autenticada. Avaliação: **falso positivo** quanto a bypass. **DECISÃO HUMANA:** dispensar com essa justificativa na UI do code scanning. OPCIONAL de hardening: o `state` não tem expiração nem uso único (o `nonce` não é armazenado), portanto uma URL de retorno capturada pode ser reapresentada enquanto a sessão do mesmo tenant estiver ativa.

## Decisão
**REPROVADO** (commit e4c9ce9dc).

- **Aprovados com evidência minha:** as correções de `smart-lead-router`, `socialSellingApproach`, `team.service` e `htmlText.ts` (CodeQL confirma 9 alertas fechados; tsc, format:check, lint e 560 testes locais verdes; suíte completa verde no CI).
- **Motivo da reprovação:** F-1 (regressão funcional no `webScraper`, obrigatória) e F-2 (código novo sem teste), mais os gates de PR ainda vermelhos (F-4 `audit-waivers`, F-5 E-1/E-2/E-3 do Schemathesis e CodeQL residual). F-4 e os dois alertas de `google.routes.ts`/`LLMGateway` dependem de decisão humana e não são defeito de execução do autor.
- Para reapresentação: corrigir F-1 e F-2 (mudança pequena, com teste), tratar E-1 do parecer anterior, e registrar as decisões humanas de F-4 e do CodeQL residual. Qualquer alteração pós e4c9ce9dc exige nova revisão (pode ser limitada ao delta). Merge/push/deploy permanecem decisões separadas.
