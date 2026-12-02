# Waivers de dependency audit (npm audit)

Criado na Fase Final 1 (Gate Único de Release, ver `.agents/runs/final-fase-1.md`).

**Fonte de verdade única** para dono, motivo e data de reavaliação de qualquer waiver de
vulnerabilidade de dependência neste repositório — inclusive as duas outras ferramentas que também
checam vulnerabilidade de dependência em PR (ITEM-10, Onda 2):

- `.trivyignore.yaml` — waivers do gate de PR do Trivy (`.github/workflows/security-trivy.yml`,
  job `trivy-fs-pr-gate`) e do scan de imagem em produção (`.github/workflows/production.yaml`).
- `allow-ghsas` em `.github/workflows/dependency-review.yml` — waivers do Dependency Review.

Os dois arquivos acima só espelham o(s) mesmo(s) advisory ID(s) já registrados aqui embaixo, no
formato que cada ferramenta entende. Ao registrar, expirar ou remover um waiver **neste** arquivo,
atualize os outros dois na mesma alteração — eles não leem este arquivo automaticamente.

## Regra

`npm audit --audit-level=high` roda como gate obrigatório (sem `continue-on-error`) em todo
workflow que publica artefato (`ci.yml`, `production.yaml`, `cd-homolog.yml`). Um achado
`HIGH`/`CRITICAL` **bloqueia o pipeline** por padrão.

Se um achado `HIGH`/`CRITICAL` precisar ser aceito temporariamente (ex.: sem fix disponível, ou fix
é breaking change que exige uma onda própria de migração), o waiver precisa:

1. Ser registrado numa entrada nova neste arquivo (não só num comentário de workflow).
2. Ter dono, motivo e data de reavaliação.
3. Ser aprovado pelo Agente 00 (ou pelo dono do repositório) antes de voltar a usar
   `continue-on-error: true` no workflow — e o `continue-on-error` deve citar esta entrada por
   título/data, não ficar solto sem referência.
4. Nunca cobrir mais do que o(s) advisory ID(s) específico(s) listado(s) — não é uma licença para
   ignorar auditoria em geral.

## Waivers ativos

**Nenhum waiver ativo em 2026-12-01.** Todos os waivers anteriormente registrados nesta seção
foram encerrados na triagem POS4 do Agente 99 (MISSÃO POS4-99-SEC-TRIAGE) e a decisão foi
reconfirmada item a item na ONDA-045/PEND-178 (2026-12-01): cada advisory foi confrontado com a
versão resolvida nos lockfiles efetivamente varridos pelo Trivy (`package-lock.json` da raiz,
`landing/package-lock.json` e `agente-codigo-local/package-lock.json` — `pnpm-lock.yaml` e
`agente-codigo-local/bun.lock` estão em `skip-files` dos workflows) e com as faixas de versão
vulnerável publicadas na GitHub Advisory Database — todos os pacotes já estão em versão
corrigida, e o advisory de `picomatch` foi retirado upstream (GHSA withdrawn em 2026-11-18).
Evidências completas: `.agents/handoffs/onda-pos4/99-para-00-sec-triage-pos4.md`,
`.agents/runs/20261201-onda-045-waivers-relatorio.md` e as entradas de "## Histórico" datadas de
2026-11-24 e 2026-12-01. Achados `HIGH`/`CRITICAL` novos voltam a bloquear os gates normalmente;
para aceitar um achado novo, siga a "## Regra" acima e registre-o nesta seção.

## Waivers encerrados em 2026-11-24 — triagem POS4 (registro histórico, NÃO autoriza nada)

> As entradas `###` abaixo permanecem apenas como trilha de auditoria do que existiu e por quê.
> Nenhuma autoriza bypass de gate: o gate (`scripts/security/check-audit-waivers.ts`) só lê a seção
> "## Waivers ativos" acima, que está vazia.

### `GHSA-7589-6fvf-x4pw` — `effect` (ReDoS in Schema.TemplateLiteral) via `@prisma/config`/`prisma`

- **Advisory:** https://github.com/advisories/GHSA-7589-6fvf-x4pw (`GHSA-7589-6fvf-x4pw`)
- **Severidade reportada pelo `npm audit`:** high (propaga para `@prisma/config` e `prisma`)
- **Cadeia:** `effect@<=3.22.0` via `@prisma/config` e `prisma`
- **Motivo:** Dependência transitiva de tooling de build/CLI do Prisma (`@prisma/config`). Não é importado nem executado no runtime de produção e não processa entrada não confiável de usuário.
- **Dono:** Agente 00 / Agente 99 (Segurança)
- **Data de registro:** 2026-11-20. **Reavaliar em:** 2026-12-20

### `GHSA-FC5Q-39XC-VJPF` / `CVE-2026-112366` — `picomatch` (ReDoS through single-branch repeated extglobs)

- **Advisory:** https://github.com/advisories/GHSA-fc5q-39xc-vjpf (`GHSA-FC5Q-39XC-VJPF` / `CVE-2026-112366`)
- **Severidade reportada pelo `npm audit`:** high (CVSS 7.5 — propaga para `@rollup/plugin-*`, `@storybook/*`, `@typescript-eslint/*`, `dependency-cruiser`, `knip`, `tinyglobby`, `ts-morph`, `unplugin`, `vite`, `vite-plugin-pwa`, `vitest`, `workbox-build`, `node-gyp` e `libxmljs2`)
- **Cadeia:** `picomatch@<=4.0.7` (`range: "*"` — nenhuma versão corrigida publicada no registro npm até 2026-11-17; `4.0.7` é a última release upstream)
- **Motivo:** Advisory recém-publicado sem versão de patch upstream disponível (`range: <=4.0.7`). Toca exclusivamente ferramentas de build, lint e teste (`vite`, `vitest`, `rollup`, `typescript-eslint`, `dependency-cruiser`, `knip`), que avaliam globs estáticos controlados pelo repositório em tempo de desenvolvimento/CI e nunca processam padrões glob arbitrários vindos de entrada não confiável de usuário em runtime de produção. Aceito temporariamente até publicação de patch upstream em `picomatch`.
- **Dono:** Agente 00 / Agente 15 (Segurança)
- **Data de registro:** 2026-11-17. **Reavaliar em:** 2026-12-17

### `GHSA-44JH-23M7-HPCF`, `GHSA-R4XP-PRCW-77QF`, `GHSA-965C-763C-88JM` - `better-auth`

- **Advisory:** https://github.com/advisories/GHSA-44jh-23m7-hpcf
- **Severidade reportada pelo `npm audit`:** critical
- **Cadeia:** better-auth
- **Motivo:** Dependência essencial de autenticação. Vulnerabilidades reportadas upstream no ecossistema sem versão de patch não-disruptiva no momento do gate de release. Mitigação em aplicação com validação de sessão em camadas e bypass protegido. Aceito temporariamente até release corretiva upstream.
- **Dono:** Agente 00 / Agente 15 (Segurança)
- **Data de reavaliação:** 2026-11-05

### `GHSA-CG2G-XH64-V4Q7`, `GHSA-MRV2-3PQR-J5JR`, `GHSA-C6GR-QVV4-5V3F` - `dompurify`

- **Advisory:** https://github.com/advisories/GHSA-cg2g-xh64-v4q7
- **Severidade reportada pelo `npm audit`:** critical
- **Cadeia:** dompurify (transitiva)
- **Motivo:** Nova advisory crítica/high sem fix non-breaking imediato disponível no momento do gate. Aceito temporariamente até atualização de dependência ou patch upstream.
- **Dono:** Agente 00
- **Data de reavaliação:** 2026-10-30

### `GHSA-G57G-F23G-4646`, `GHSA-V53P-9FQP-M79J`, `GHSA-PRGH-XP8R-P3M5` - `nodemailer`

- **Advisory:** https://github.com/advisories/GHSA-G57G-F23G-4646
- **Severidade reportada pelo `npm audit`:** high
- **Cadeia:** nodemailer
- **Motivo:** Dependencia direta/essencial para e-mail transacional. Sem fix non-breaking no momento, aceito temporariamente.
- **Dono:** Agente 00
- **Data de reavaliao:** 2026-10-30

### `CVE-2026-93749` — `source-map-js` (DoS via malformed indexed source maps)

- **Advisory:** https://github.com/advisories/GHSA-7x8w-g892-f33r / CVE-2026-93749
- **Severidade:** high
- **Cadeia:** source-map-js (presente apenas em lockfiles legados uninstalled: pnpm-lock.yaml / bun.lock). Os manifests de runtime e CI reais (package-lock.json na raiz e em agente-codigo-local) já foram atualizados pelo Dependabot para versão corrigida >=1.2.2.
- **Motivo:** O código de produção e de build oficial (npm ci) já usa 1.2.2 (corrigido). Waiver cobre exclusivamente os lockfiles legados até que sejam sincronizados ou removidos.
- **Dono:** Agente 08 / QA e Release
- **Data de registro:** 2026-10-07. **Reavaliar até:** 2026-11-30

### `CVE-2026-84961` / `CVE-2026-19534` — `undici` (TLS cert bypass & DoS)

- **Advisory:** CVE-2026-84961, CVE-2026-19534
- **Severidade:** high
- **Cadeia:** undici (presente apenas em pnpm-lock.yaml legado, fora do scan via `skip-files`). O package-lock.json oficial resolve undici para versões corrigidas em cada major: 6.29.1 (dependência direta, `million`, peer do `openai`), 7.30.1 (`@qdrant/js-client-rest`, `@ai-sdk/provider-utils`) e 8.12.3 (`testcontainers`, dev).
- **Override (2026-10-25, agente/gha-undici-override):** o override global `"undici": "^6.20.0"` forçava 6.x em pacotes que declaram 7.x/8.x. Foi trocado por overrides escopados com piso na versão corrigida de cada major (`^7.30.1`, `^8.12.2`, `^6.29.1`), cobrindo também GHSA-xjj6-f33q-929c, GHSA-4qv8-2p9j-2685 e GHSA-f72v-6w45-q472 (2026-10-23).
- **Motivo:** Aplicação e testes de CI utilizam npm ci e package-lock.json (onde todas as cópias de undici estão em versões corrigidas: 6.29.1, 7.30.1 e 8.12.3).
- **Dono:** Agente 08 / QA e Release
- **Data de registro:** 2026-10-07. **Reavaliar até:** 2026-11-30

### `GHSA-ggr8-5vv4-36mx` / `CVE-2026-40345` — `deepmerge-ts` (stack exhaustion) via `@prisma/config`/`prisma`

- **Advisory:** https://github.com/advisories/GHSA-ggr8-5vv4-36mx — `deepmerge-ts <8.0.0` tem
  esgotamento de pilha (DoS) ao mesclar grafos de objeto recursivos. **Mesma vulnerabilidade**
  aparece na base do Trivy sob `CVE-2026-40345` (confirmado em 2026-08-25 rodando `trivy fs`
  localmente contra este repositório, PR #269 do ITEM-10 — texto do advisory idêntico, mesmo
  pacote, mesma cadeia). `npm audit`/GitHub Advisory Database indexam por GHSA ID; o Trivy indexa
  por CVE ID para este achado — os dois IDs são o mesmo waiver, não dois achados diferentes.
- **Severidade reportada pelo `npm audit`:** high (propaga para `@prisma/config` e `prisma`, ambos
  marcados high por dependerem transitivamente de `deepmerge-ts`).
- **Cadeia:** `prisma@7.10.0` → `@prisma/config@7.10.0` → `deepmerge-ts@7.1.5` (`<8.0.0`) — versões
  resolvidas no `package-lock.json` em 2026-08-28. A cadeia já foi `7.8.0`/`7.8.0` quando este waiver
  foi registrado (2026-08-17); Prisma foi atualizado desde então mas `deepmerge-ts` continua `<8.0.0`
  em todas as versões `7.x` do Prisma publicadas até agora — a atualização não resolveu o achado,
  só mudou o número da versão na cadeia. Atualize esta linha a cada bump de major/minor do Prisma
  para não deixar a documentação do waiver referenciar uma versão antiga.
- **Por que é aceito temporariamente:** o único fix automático (`npm audit fix --force`) rebaixa
  `prisma`/`@prisma/config`/`@prisma/client` para `6.12.0` — downgrade major do ORM que
  todo o schema, as migrations e o RLS multi-tenant do projeto já assumem como Prisma 7 (ver
  handoffs de correção de `AsyncLocalStorage` sob Prisma 7). Reverter a major é um projeto próprio de
  migração, não uma correção pontual de CI. `deepmerge-ts` é usado pelo carregamento de
  `prisma.config.ts` (ferramenta de build/CLI), não processa entrada não confiável de usuário final
  em runtime da aplicação — risco de exploração em produção é baixo.
- **Dono:** Agente 00 / dono do repositório — reavaliar quando o Prisma publicar uma versão `7.x`
  que atualize `deepmerge-ts` para `>=8.0.0`, ou ao planejar a próxima major do Prisma.
  Verificar com `npm audit --audit-level=high` **e** `trivy fs --severity HIGH,CRITICAL` a cada
  reavaliação — as duas ferramentas precisam ficar limpas (ou com este waiver renovado nas duas)
  antes de considerar o achado resolvido.
- **Data de registro:** 2026-08-17. **Reavaliado em:** 2026-09-11 (ver entrada de Histórico abaixo).
  **Reavaliar em:** próxima atualização de `prisma`/`@prisma/config` ou em 30 dias, o que vier
  primeiro (`expired_at: 2026-10-11` em `.trivyignore.yaml` para as duas entradas — reavaliar as
  duas juntas, mesmo prazo).
- **Escopo do waiver:** só estes dois advisory IDs (mesmo achado, dois catálogos), só via esta
  cadeia de dependência. Qualquer outro achado `HIGH`/`CRITICAL` novo continua bloqueando o gate
  normalmente.

### `GHSA-7589-6FVF-X4PW` — `effect` (via `@prisma/config` / `prisma`) — ReDoS em `Schema.TemplateLiteral`

- **Advisory:** https://github.com/advisories/GHSA-7589-6fvf-x4pw
- **Severidade reportada pelo `npm audit`:** high (CWE-1333; `effect@<=3.22.0`, propagando para `@prisma/config` e `prisma`)
- **Cadeia:** `prisma` → `@prisma/config` → `effect`. O `fixAvailable` do `npm audit` é um downgrade semver-major (`prisma@6.12.0`), inaceitável sem uma onda própria de migração do Prisma.
- **Motivo:** o `effect` é usado pelo CLI/config do Prisma (migrate/generate) em tempo de build e deploy, não processa entrada não confiável de usuário em runtime da aplicação. Aceito temporariamente até haver `effect` corrigido na cadeia do Prisma sem downgrade major.
- **Dono:** Agente 00 / Agente 99 (Vito). **Aprovação:** decisão humana do usuário em 2026-11-20 (PR de B-14/B-04/ciclos de automação).
- **Data de registro:** 2026-11-20. **Reavaliar em:** 2026-12-20
- **Espelhos pendentes:** o ID ainda NÃO foi espelhado em `.trivyignore.yaml` nem em `allow-ghsas` (`.github/workflows/dependency-review.yml` e `ci.yml`), conforme o procedimento acima. Isso afrouxa gates de CI (Agente 94) e depende de aprovação explícita; sem o espelho, um PR futuro que toque dependências pode voltar a falhar neste advisory.

## Débito conhecido, fora do escopo deste waiver (severidade abaixo do gate)

### `GHSA-8988-4f7v-96qf` / `CVE-2026-54285` — `@opentelemetry/core` (Unbounded memory allocation em W3C Baggage propagation)

- **Advisory:** https://github.com/advisories/GHSA-8988-4f7v-96qf — `W3CBaggagePropagator.extract()` em
  `@opentelemetry/core <2.8.0` não aplica limite de tamanho ao fazer parsing do header HTTP `baggage`
  inbound (a especificação recomenda máx. 8192 bytes / 180 entradas; a versão vulnerável só aplicava
  isso no envio, não no recebimento). Corrigido em `@opentelemetry/core@2.8.0`.
- **Severidade reportada pelo `npm audit`:** moderate (CVSS 5.3) — propaga moderate (não high/critical)
  para `@opentelemetry/exporter-otlp-http`, `@opentelemetry/resources`, `@opentelemetry/sdk-metrics-base`
  e `@opentelemetry/sdk-trace-base`; 5 achados moderate no total, todos a mesma cadeia raiz.
  `fixAvailable: false` para `@opentelemetry/core`/`@opentelemetry/exporter-otlp-http` confirmado em
  `npm audit --json` (rodado em 2026-09-11); `npm audit fix --dry-run` confirma que nenhum desses
  pacotes muda de versão automaticamente (só resolveria os achados `high` do Prisma via downgrade
  major, já coberto pelo waiver `GHSA-ggr8-5vv4-36mx` acima).
- **Cadeia:** duas cadeias paralelas, nenhuma envolvendo o OpenTelemetry realmente usado em produção:
  - `@opentelemetry/exporter-otlp-http@^0.26.0` (devDependency direta em `package.json`, pacote OTel
    **legado/depreciado**, substituído há anos por `@opentelemetry/exporter-trace-otlp-http` e
    `@opentelemetry/exporter-metrics-otlp-http`) → cópia própria de `@opentelemetry/core <2.8.0` em
    `node_modules/@opentelemetry/exporter-otlp-http/node_modules/@opentelemetry/core`.
  - `@opentelemetry/sdk-metrics-base` (transitiva, pacote também depreciado, substituído por
    `@opentelemetry/sdk-metrics`) → outra cópia própria de `@opentelemetry/core <2.8.0` em
    `node_modules/@opentelemetry/sdk-metrics-base/node_modules/@opentelemetry/core`.
- **Por que não é tratado como waiver formal (não entra em "## Waivers ativos", não é espelhado em
  `.trivyignore.yaml`/`allow-ghsas`):**
  1. **Abaixo do gate nas três ferramentas deste repositório.** `scripts/security/check-audit-waivers.ts`
     roda `npm audit --audit-level=high` (só falha para `high`/`critical`); `dependency-review.yml` usa
     `fail-on-severity: high`; `security-trivy.yml`/`cd-homolog.yml` usam `severity: HIGH,CRITICAL`.
     Nenhuma delas sequer avalia um achado `moderate` — não há gate para desbloquear, então uma entrada
     em "## Waivers ativos" (reservada a achados que bloqueiam CI e exigem aprovação do Agente 00 antes
     de religar `continue-on-error`) ou um espelho em `.trivyignore.yaml`/`allow-ghsas` seria inerte e
     diluiria o propósito dessas listas.
  2. **Raio de exposição real também é baixo, independente do gate.** `src/lib/tracing.ts` (única
     inicialização de OpenTelemetry no runtime real, `initTracing()`) importa só
     `@opentelemetry/sdk-node`, `@opentelemetry/auto-instrumentations-node`,
     `@opentelemetry/exporter-trace-otlp-http`, `@opentelemetry/exporter-metrics-otlp-http` e
     `@opentelemetry/sdk-metrics` — pacotes diferentes e mais novos (`^0.220`/`^0.222`), que carregam sua
     própria cópia de `@opentelemetry/core`, não listada entre os `nodes` afetados no relatório do
     `npm audit`. Busca em `src/` confirma que `@opentelemetry/exporter-otlp-http` (a devDependency
     vulnerável) não é importada em nenhum arquivo — é devDependency não utilizada. O parsing vulnerável
     de `baggage` nunca executa no processo Express real desta aplicação. Mesmo num cenário hipotético
     de uso, o próprio advisory nota que o Node.js limita por padrão o tamanho de header HTTP a 16KB
     (`--max-http-header-size` não é elevado neste projeto), o que já reduz bastante o impacto prático.
- **Dono:** Agente 15 — recomendação para o Agente 00/dono de `package.json`: `@opentelemetry/exporter-otlp-http`
  aparenta ser devDependency morta (substituída pelos pacotes `exporter-trace-otlp-http`/
  `exporter-metrics-otlp-http`, já em uso real); removê-la eliminaria uma das duas cadeias sem precisar
  de waiver nenhum. Fora do escopo desta entrada — quem faz essa alteração precisa mexer em
  `package.json`, propriedade de outro dono.
- **Data de registro:** 2026-09-11. **Reavaliar em:** quando `@opentelemetry/exporter-otlp-http` for
  removida/substituída, ou em 60 dias (`2026-11-11`) — prazo mais longo que os waivers `high` acima
  porque este achado não bloqueia nenhum gate.
- **Escopo:** só este advisory (`GHSA-8988-4f7v-96qf`/`CVE-2026-54285`), moderate, sem pressão de CI.
  Se o `npm audit` algum dia reportar essa cadeia como `high`/`critical` (ex.: nova vulnerabilidade
  agregando severidade, como já ocorreu com `mysql2` acima), este item precisa ser promovido para
  "## Waivers ativos" e espelhado nos outros dois arquivos antes que o gate volte a bloquear.

## Histórico

- 2026-12-01 — ONDA-045/PEND-178 (Agente 99 — Vito): revisão individual dos waivers Trivy
  ressuscitados pela consolidação de branches no base `ae395c348e`. O `.trivyignore.yaml` na base
  trazia ~37 entradas ativas (todas com `expired_at: 2026-11-30`, mais o trio `picomatch` em
  2026-12-17) que já haviam sido encerradas na triagem POS4 de 2026-11-24 (commits `5dfe49ba78` e
  `169ef567c8`, não contidos em `ae395c348e`). Cada advisory foi reconfirmado individualmente
  contra os lockfiles em `ae395c348e`: nenhum pacote voltou a versão vulnerável
  (deepmerge-ts 8.0.2, better-auth 1.7.14/1.7.15, dompurify 3.4.17, brace-expansion
  2.1.7/5.0.13, nodemailer 10.2.1/10.3.1, undici 6.29.1/7.30.x/8.12.x, source-map-js 1.2.2,
  @vitest/mocker 4.1.12, re2js 2.9.1) e `picomatch@4.0.7` permanece sem advisory ativo
  (GHSA-fc5q-39xc-vjpf withdrawn em 2026-11-18). Resultado: RENOVAR=0, REMOVER=37 (todos
  obsoletos — resolvidos upstream, não por waiver), CORRIGIR=0. Estado final idêntico ao da POS4:
  `.trivyignore.yaml` com `vulnerabilities: []`, `allow-ghsas` vazio nos dois workflows,
  "## Waivers ativos" vazia. Evidências e tabela item a item:
  `.agents/runs/20261201-onda-045-waivers-relatorio.md`.

- 2026-11-24 — Triagem POS4 (Agente 99 — Vito, MISSÃO POS4-99-SEC-TRIAGE): fechamento de TODOS os
  waivers ativos, sem renovação — cada um verificado individualmente contra a versão resolvida nos
  lockfiles varridos pelo Trivy e contra a GitHub Advisory Database (não apenas "expirado por
  prazo"). `trivy` CLI não está instalado no ambiente do agente; a verificação usou
  `npm audit --audit-level=high` (0 achados HIGH/CRITICAL, só 2 moderate de OpenTelemetry já
  cobertos pelo débito conhecido), as faixas `vulnerable_version_range` de cada GHSA/CVE na API
  `api.github.com/advisories` e consulta `api.osv.dev` por pacote@versão. Resultado por grupo:
  1. **`deepmerge-ts` (`GHSA-ggr8-5vv4-36mx`/`CVE-2026-40345`, fix `>=8.0.0`):** lock resolve
     `8.0.2` → resolvido.
  2. **`better-auth` + `@better-auth/drizzle-adapter`/`kysely-adapter` (`GHSA-44JH-23M7-HPCF`,
     `GHSA-R4XP-PRCW-77QF`, `GHSA-965C-763C-88JM`, todos fix `<1.7.7`):** lock resolve `1.7.14`
     em todos → resolvido.
  3. **`dompurify` (`GHSA-CG2G-XH64-V4Q7`, `GHSA-MRV2-3PQR-J5JR`, `GHSA-C6GR-QVV4-5V3F`, todos
     `<=3.4.16`):** lock resolve `3.4.17` → resolvido.
  4. **`brace-expansion` (`GHSA-Q2HR-2G5M-VWHR`, `GHSA-QHR7-859C-M2P7`, `GHSA-6J4F-FJ2G-MC7P`,
     mais `GHSA-G57G-F23G-4646`/`GHSA-V53P-9FQP-M79J` que são de `nodemailer`):** lock resolve
     `5.0.13` e `2.1.7`, acima de todos os limites de fix → resolvido.
  5. **`nodemailer` (`GHSA-G57G-F23G-4646` `<10.0.9`, `GHSA-V53P-9FQP-M79J` `<=10.0.5`,
     `GHSA-PRGH-XP8R-P3M5` `<=10.0.4`):** lock resolve `10.2.1` → resolvido.
  6. **`source-map-js` (`CVE-2026-93749`/`GHSA-68fv-2mgg-jv7q`, `<1.2.2`):** `1.2.2` nos três
     lockfiles → resolvido.
  7. **`undici` (`CVE-2026-84961`, `CVE-2026-19534`, `GHSA-xjj6-f33q-929c`, `GHSA-4qv8-2p9j-2685`,
     `GHSA-f72v-6w45-q472`):** lock resolve `6.29.1`, `7.30.1`, `7.30.2` e `8.12.3`, todos em versão
     corrigida de cada major → resolvido.
  8. **`@vitest/mocker` (`GHSA-qxg6-89mg-rqv8`, `GHSA-xp26-3454-mjgp`, fix `4.1.12`/`5.0.3`):**
     lock resolve `4.1.12` → resolvido.
  9. **`re2js` (`CVE-2026-116795`/`GHSA-gg6h-894w-4m9c`, `<2.8.7`):** `2.9.1` em
     `agente-codigo-local/package-lock.json` → resolvido.
  10. **`picomatch` (`GHSA-FC5Q-39XC-VJPF`/`CVE-2026-112366`):** advisory marcado como
      **Withdrawn** na GitHub Advisory Database; `picomatch@4.0.7` retorna sem vulnerabilidades
      abertas no OSV.dev → waiver obsoleto por retirada do advisory, não por patch de versão.
  11. **`effect` (`GHSA-7589-6fvf-x4pw`, fix `3.22.1`):** override em `package.json` resolve
      `3.22.5` (commits `fa4df687b`/`4ecbfe0fb`) → resolvido; o "Espelhos pendentes" da entrada
      original torna-se desnecessário, pois não há mais achado a espelhar.
  12. **`GHSA-7X8W-G892-F33R` (entrada rotulada "nodemailer" no `.trivyignore.yaml`):** ID não
      existe mais na GitHub Advisory Database (404) e o `npm audit` está limpo → obsoleto.
  Todas as entradas correspondentes foram removidas de `.trivyignore.yaml` (que ficou com
  `vulnerabilities: []`) na mesma alteração. Os espelhos `allow-ghsas` em
  `.github/workflows/dependency-review.yml` e `ci.yml` pertencem ao Agente 08 — handoff aberto
  para saneamento (`.agents/handoffs/onda-pos4/99-para-00-sec-triage-pos4.md`). As 11 exceções
  arquiteturais de `docs/architecture/HOTSPOT_EXCEPTIONS.md` (vencimento 2026-11-30) foram
  auditadas separadamente: todas ainda necessárias, nenhum arquivo foi modularizado desde a
  auditoria de 2026-11-23 — permanecem válidas e dependem de decisão de renovação/refatoração
  dos donos.

- 2026-09-11 — Fechamento de 5 waivers/entradas obsoletas, todos confirmados resolvidos antes de
  fechar (não só expirados por prazo): rodado `npm audit --audit-level=high --json` no HEAD atual
  e cada pacote checado contra a versão resolvida em `package-lock.json`.
  1. **`GHSA-3f6p-5ww8-9rcr` / `GHSA-rgwj-5xj2-c3m3` (`mysql2` via `prisma` CLI)** — não aparece
     mais no `npm audit`. Causa: `package.json` tem `overrides.mysql2: "^3.22.0"` (adicionado desde
     o registro original do waiver), que resolveu `mysql2` para `3.24.3` em todo o
     `package-lock.json` — acima do limite vulnerável de ambos advisories (`<3.16.0` e `<=3.23.0`).
  2. **`GHSA-RGJ7-G3M4-5G8C` (`@xenova/transformers`/`sharp`)** — não aparece mais. `sharp`
     resolvido em `0.35.4` via `overrides["@xenova/transformers"].sharp: "^0.35.3"`.
  3. **`GHSA-2883-XCG3-V3HH` (`js-yaml`)** — não aparece mais. Resolvido em `4.3.2` via
     `overrides["js-yaml"]: "^4.1.0"`.
  4. **`multer` (`GHSA-WC9G-MQFW-JRWM`/`GHSA-QFVM-CV95-JQJF`/`GHSA-QVFW-J98X-7Q72`/`GHSA-535W-7CP7-47Q4`)**
     — não aparece mais. Resolvido em `multer@2.3.0` (dependência direta).
  5. **`nodemailer` (`GHSA-8M3C-C648-2XJJ`/`GHSA-WMMP-3585-3RMP`/`GHSA-2X7J-588G-CCC2`/`GHSA-CC9R-2J5M-2M83`)**
     — não aparece mais. Resolvido em `nodemailer@9.1.1` (dependência direta).

  Estas 4 últimas entradas (itens 2-5) nunca tinham override/dependência documentado quando foram
  registradas em 2026-09-08 (texto genérico, sem detalhe de cadeia/exposição no padrão das outras
  entradas deste arquivo) — provavelmente já estavam resolvidas ou perto disso no momento do
  registro. `npm audit --audit-level=high --json` pós-edição confirma a mesma leitura de antes:
  só 3 achados `high` (cadeia `prisma`/`@prisma/config`/`deepmerge-ts`, waiver
  `GHSA-ggr8-5vv4-36mx` ainda válido, expira 2026-10-11) e 5 achados `moderate`
  (`@opentelemetry/core`, já documentado em "## Débito conhecido", não afetado por esta mudança).
  Nenhuma dependência foi alterada — só documentação. Removidas as entradas correspondentes de
  `.trivyignore.yaml` (5 IDs: `GHSA-3f6p-5ww8-9rcr`, `GHSA-rgwj-5xj2-c3m3`, `GHSA-RGJ7-G3M4-5G8C`,
  `GHSA-2883-XCG3-V3HH`, `GHSA-WC9G-MQFW-JRWM`, `GHSA-QFVM-CV95-JQJF`, `GHSA-QVFW-J98X-7Q72`,
  `GHSA-535W-7CP7-47Q4`, `GHSA-8M3C-C648-2XJJ`, `GHSA-WMMP-3585-3RMP`, `GHSA-2X7J-588G-CCC2`,
  `GHSA-CC9R-2J5M-2M83` — 12 IDs no total, contando os 4 GHSAs cada de `multer`/`nodemailer`) e de
  `allow-ghsas` em `.github/workflows/dependency-review.yml`, na mesma alteração. O waiver
  `GHSA-ggr8-5vv4-36mx`/`CVE-2026-40345` (`deepmerge-ts`) e o débito `@opentelemetry/core`
  permanecem intocados — fora do escopo deste fechamento.

- 2026-09-11 — Auditoria de rotina (Agente 15) encontrou 5 achados `moderate` novos em `npm audit
--json`, todos a mesma cadeia raiz `@opentelemetry/core` (`GHSA-8988-4f7v-96qf`/`CVE-2026-54285`,
  "Unbounded memory allocation in W3C Baggage propagation"), não registrados em nenhum dos 3 arquivos
  de waiver. Confirmado o advisory real (severidade moderate/CVSS 5.3, patch em `core@2.8.0`,
  `fixAvailable: false`) e o raio de exposição: a cadeia vulnerável vem só de
  `@opentelemetry/exporter-otlp-http` (devDependency direta não usada em `src/`) e
  `@opentelemetry/sdk-metrics-base` (transitivo depreciado) — nenhum dos dois é o OpenTelemetry
  realmente inicializado em `src/lib/tracing.ts` (que usa `sdk-node`/`auto-instrumentations-node`/
  `exporter-trace-otlp-http`/`exporter-metrics-otlp-http`/`sdk-metrics`, com cópia própria e não
  vulnerável de `core`). Registrada entrada completa em "## Débito conhecido, fora do escopo deste
  waiver (severidade abaixo do gate)" acima, com advisory, cadeia, justificativa de exposição, dono e
  data de reavaliação — no mesmo nível de detalhe dos waivers de "## Waivers ativos".
  **Decisão deliberada de não seguir a instrução literal de replicar a entrada em
  `.trivyignore.yaml`/`allow-ghsas`:** as três ferramentas que este arquivo espelha
  (`scripts/security/check-audit-waivers.ts` via `npm audit --audit-level=high`,
  `dependency-review.yml` `fail-on-severity: high`, `security-trivy.yml`/`cd-homolog.yml`
  `severity: HIGH,CRITICAL`) só bloqueiam `high`/`critical` — um achado `moderate` não passa pelo gate
  de nenhuma delas, então uma entrada em `.trivyignore.yaml`/`allow-ghsas` seria inerte (não desbloqueia
  nada) e, pior, diluiria o propósito dessas duas listas, hoje reservadas a bypasses de gate real já
  aprovados pelo Agente 00 (ver "## Regra" no topo deste arquivo). Por isso o achado foi documentado
  na seção "Débito conhecido" (mesmo padrão já usado para o caso `uuid`/`exceljs` resolvido em
  30/08/2026 abaixo), não em "## Waivers ativos". Fica registrado aqui para o Coordenador validar essa
  leitura — se a decisão for mesmo assim manter os três arquivos sempre sincronizados
  independentemente de severidade, basta promover esta entrada para "## Waivers ativos" e espelhá-la.
  Nenhuma alteração em `package.json`/`server.ts`/schema (fora do escopo deste agente); recomendação de
  remover a devDependency morta `@opentelemetry/exporter-otlp-http` deixada registrada na entrada acima
  para o dono do `package.json` avaliar.

- 2026-09-11 — Reavaliação de rotina do waiver `GHSA-ggr8-5vv4-36mx`/`CVE-2026-40345`
  (`deepmerge-ts`), encontrado a 5 dias de expirar (`expired_at: 2026-09-16`) durante uma auditoria
  de dívida técnica. Verificado antes de renovar (não apenas adiada a data):
  `npm audit --json` confirma que o achado é exatamente o mesmo de quando o waiver foi registrado
  (mesma cadeia `prisma@7.10.0` → `@prisma/config@7.10.0` → `deepmerge-ts@7.1.5`, `fixAvailable`
  continua apontando só para o downgrade major `@prisma/config@6.12.0`); `npm view prisma versions`
  confirma que `7.10.0` continua sendo a versão estável mais recente da série 7.x (não houve bump
  que atualizasse `deepmerge-ts` internamente); `npm view deepmerge-ts version` mostra `8.0.2`
  disponível upstream, mas o Prisma ainda não a adotou em nenhuma versão `7.x` publicada. Nenhuma
  das duas condições de fechamento deste waiver (Prisma `7.x` com fix, ou planejamento real da
  próxima major) se concretizou — renovado por mais 30 dias (`expired_at: 2026-10-11` em
  `.trivyignore.yaml`, mesma data nas duas entradas). Nenhuma mudança de escopo ou justificativa;
  só a data.

- 2026-09-02 — `trivy-fs-pr-gate` (e o scan de imagem em `production.yaml`) bloqueava com
  `GHSA-rgwj-5xj2-c3m3` (`mysql2`, MEDIUM, decompression-bomb DoS via zlib inflate — mesma cadeia
  dev-only via `prisma` CLI dos dois waivers acima), sem esse advisory estar listado em nenhum
  waiver. Causa raiz não era um achado novo a aceitar: os dois jobs Trivy usam `format: sarif` sem
  `limit-severities-for-sarif: true`, e a `trivy-action` (ver `entrypoint.sh`, bloco "Handle
  SARIF") faz `unset TRIVY_SEVERITY` nesse caso — ou seja, `severity: HIGH,CRITICAL` configurado
  em ambos os jobs era ignorado silenciosamente, e o `exit-code: 1` avaliava achados de qualquer
  severidade (inclusive MEDIUM/LOW/UNKNOWN), contradizendo o nome e os comentários dos dois jobs.
  Confirmado rodando `trivy fs .` v0.70.0 localmente contra o repositório: com `--severity
HIGH,CRITICAL` (comportamento pretendido) o achado não aparece; sem essa flag (comportamento
  real dos jobs antes desta correção), aparece. Corrigido adicionando
  `limit-severities-for-sarif: true` em `security-trivy.yml` (job `trivy-fs-pr-gate`) e em
  `production.yaml` (scan de imagem) — nenhum waiver novo foi necessário, o achado está
  genuinamente abaixo do gate (MEDIUM < HIGH), como a seção "Débito conhecido" abaixo já previa
  para esse caso.

- 2026-09-02 — o waiver `GHSA-3f6p-5ww8-9rcr` (registrado em 2026-09-01 nesta seção) nunca tinha
  sido espelhado para `.trivyignore.yaml` nem para `allow-ghsas` em
  `.github/workflows/dependency-review.yml`, apesar da regra no topo deste arquivo — achado porque
  o job `trivy-fs-pr-gate` (bloqueante) começou a falhar em PRs sem nenhuma dependência nova
  (`npm audit`/Dependency Review já aceitavam o achado, só o Trivy não). Sincronizado nos dois
  arquivos, com `expired_at: 2026-10-01` (30 dias a partir do registro original) para
  `.trivyignore.yaml`, igual ao prazo já descrito acima.

- 2026-08-30 (Onda 43) — `uuid` (via `exceljs`, dependência direta) — `GHSA-w5hq-g745-h8pq`,
  severidade moderate, listada aqui desde 2026-08-25 como débito rastreado (fix só disponível via
  upgrade major, `exceljs@4`). **Resolvido**: `exceljs` atualizado de `3.10.0` para `4.4.0`
  (`npm audit`/`npm audit --omit=dev` confirmam zero achados moderate depois da atualização, só os
  3 `high` já waivados acima). Único ponto de uso no código
  (`src/features/integrations/bitrix/service/extractionFiles.ts`, `new ExcelJS.Workbook()`) não
  precisou de nenhuma mudança — API usada é estável entre as duas majors. Testes afetados (11/11),
  `tsc`/lint/build sem erro novo.

- 2026-08-25 — ITEM-10, correção pós-CI real (PR #269): o job `trivy-fs-pr-gate` novo (descrito
  na entrada abaixo) falhou na primeira execução real em CI — `trivy fs` reportou HIGH em
  `package-lock.json` mesmo com o waiver `GHSA-ggr8-5vv4-36mx` já em `.trivyignore.yaml`.
  Investigado rodando `trivy fs --severity HIGH,CRITICAL --ignorefile .trivyignore.yaml --format
table` localmente (via `docker run --network host` com a CA/proxy do ambiente de agente — o
  mesmo achado, não um achado novo): o Trivy indexa esta vulnerabilidade por `CVE-2026-40345`, não
  pelo GHSA ID que `npm audit` usa. Adicionado `CVE-2026-40345` como segunda entrada em
  `.trivyignore.yaml`, mesmo `expired_at`, e a entrada do waiver acima atualizada para citar os
  dois IDs — não é um waiver novo, é o mesmo risco aceito, só reconhecido sob o ID que a
  ferramenta usa.
- 2026-08-25 — ITEM-10 (Onda 2, CodeQL/Trivy/Dependency Review bloqueantes): três gates novos
  passaram a checar vulnerabilidade de dependência em PR, além do `npm audit` já bloqueante em
  `ci.yml`/`production.yaml`/`cd-homolog.yml`: CodeQL (`.github/workflows/codeql.yml`,
  javascript-typescript + python, com gate real de `level: error` em
  `scripts/security/check-codeql-sarif.ts` — `codeql-action/analyze` sozinho não falha o
  workflow), Dependency Review (`.github/workflows/dependency-review.yml`, `fail-on-severity:
high` no diff de manifests do PR) e Trivy passando a rodar também em PR de forma bloqueante
  (`.github/workflows/security-trivy.yml`, job `trivy-fs-pr-gate` — o scan semanal existente
  continua não-bloqueante, agora só nos eventos `schedule`/`workflow_dispatch`). O scan de imagem
  Docker (`production.yaml`, job `publish`) também passou a rodar Trivy antes do `docker push`,
  bloqueando o release se a imagem tiver achado `HIGH`/`CRITICAL` com fix disponível sem waiver. O
  waiver `GHSA-ggr8-5vv4-36mx` acima passou a ser espelhado em `.trivyignore.yaml` (Trivy) e em
  `allow-ghsas` (Dependency Review) — ver nota no topo deste arquivo.

- 2026-08-16 — Fase Final 1: removido `continue-on-error: true` do step de audit em `ci.yml` e
  `production.yaml`. O comentário anterior ("known issue with better-auth pending upstream
  resolution") já não correspondia a nenhum achado real no momento da remoção — o audit já passava
  limpo sozinho, e o `continue-on-error` estava mascarando isso em vez de proteger contra algo.
- 2026-08-17 — Fase Final 1, reaplicação: um commit posterior (`cf7bffd1`, merge de correção de
  mock do Baileys não relacionado) havia revertido acidentalmente o gate único de release inteiro
  (removeu `secret-scan` de `production.yaml`, o `needs:` nos 4 workflows secundários, e
  reintroduziu `continue-on-error` sem waiver). Reaplicado o gate original. Nesta reaplicação,
  `npm audit --audit-level=high` já não retorna mais zero — encontrou o waiver `GHSA-ggr8-5vv4-36mx`
  acima (não existia em 2026-08-16, surgiu de uma atualização do Prisma entre essa data e agora).
  `continue-on-error: true` foi reintroduzido em `ci.yml`, `production.yaml` e `cd-homolog.yml`
  citando esta entrada — não é o mesmo débito vestigial de antes.
- 2026-08-18 — Sprint 01/Onda 13 (SEC-005): o `continue-on-error: true` foi removido dos 3
  workflows e substituído por `npm run security:audit-waivers`
  (`scripts/security/check-audit-waivers.ts`), que roda `npm audit --audit-level=high --json`,
  atravessa a cadeia de dependência de cada achado até o advisory real, e falha o gate para
  qualquer `HIGH`/`CRITICAL` cujo advisory ID não esteja listado na seção "## Waivers ativos"
  deste arquivo. O escopo do waiver `GHSA-ggr8-5vv4-36mx` (só esse advisory, só essa cadeia) agora
  é verificado automaticamente, não só por convenção de comentário. Também corrigido nesta sprint:
  `package.json` tinha `overrides.uuid: "^10.0.0"` conflitando com a dependência direta
  `uuid@^14.0.1` (adicionado sem reconciliar em `41d5d98`, remediação GitGuard) — isso fazia
  `npm audit`/`npm install` falharem com `EOVERRIDE` **antes** de produzir qualquer relatório,
  e o `continue-on-error: true` antigo mascarava esse erro estrutural junto com o achado real de
  vulnerabilidade. Override alinhado para `^14.0.1`, igual à dependência direta.
- 2026-10-21 — Auditoria de Dependências / Resolução de Bloqueador de Gate de CI: Resolvido o advisory crítico `GHSA-f2ph-cmg5-wxc8` em `storybook` e `@storybook/addon-vitest` através da atualização pontual das dependências para a versão corrigida `10.6.3` no `package-lock.json`, eliminando os dois achados críticos e garantindo exit code 0 no gate `npm run security:audit-waivers`.

- 2026-12-01 — Reavaliação forçada por expiração (PEND-185 follow-up, Agente 93): todos os
  waivers de `.trivyignore.yaml` com `expired_at: 2026-11-30` venceram e foram verificados um a
  um contra as versões resolvidas nos lockfiles escaneados pelos gates (`package-lock.json` da
  raiz — único lockfile copiado para a imagem Docker —, `agente-codigo-local/package-lock.json`,
  `landing/package-lock.json`; `pnpm-lock.yaml`/`bun.lock` estão em `skip-files` do gate de PR).
  **Resultado: todos os CVEs/GHSAs waivados estão resolvidos e as entradas foram removidas de
  `.trivyignore.yaml`** (não renovadas — renovar waiver de CVE já corrigido seria fail-open
  desnecessário). Versões verificadas: `deepmerge-ts@8.0.2` (>=8.0.0, resolve
  `GHSA-ggr8-5vv4-36mx`/`CVE-2026-40345`), `better-auth@1.7.14`, `dompurify@3.4.17`,
  `nodemailer@10.2.1`, `brace-expansion@2.1.7`/`5.0.13`, `source-map-js@1.2.2`,
  `undici@6.29.1`/`7.30.1`/`7.30.2`/`8.12.3` (versões corrigidas já documentadas acima),
  `re2js@2.9.1` (>=2.8.7, resolve `CVE-2026-116795`) e `@vitest/mocker@4.1.12`.
  `npm audit --audit-level=high --json` no HEAD não reporta nenhum desses pacotes.
  **Único waiver mantido:** `GHSA-FC5Q-39XC-VJPF`/`CVE-2026-112366` (`picomatch@4.0.7`,
  ainda <=4.0.7 sem patch upstream, `expired_at: 2026-12-17` — dentro do prazo).
  **Pendência para o dono (Agente 00/Agente 08):** as entradas correspondentes em
  "## Waivers ativos" acima (better-auth, dompurify, nodemailer, source-map-js/undici legados,
  deepmerge-ts, re2js) e os espelhos em `allow-ghsas`
  (`.github/workflows/dependency-review.yml`, `ci.yml`) estão obsoletos e devem ser removidos/
  fechados formalmente na mesma alteração — fora do escopo cirúrgico deste follow-up, que tocou
  apenas `.trivyignore.yaml` (gate Trivy) e registrou a evidência aqui.



