# P0-07 — Rollout e rollback dos estáticos protegidos (/tools, /design-lab)

**Candidato:** `c286185c13bca42ff70c5c95bd15495ec44e794a` (32c02d41 + b96f3fd5 + c286185c)
**Demanda:** DEM-20261123-001 · **Estado:** aceite de rollout BLOQUEADO até validação em staging.
**Escopo:** procedimentos técnicos. Nenhuma ação em produção está autorizada por este documento.

## 1. O que muda no rollout

| Camada | Antes | Depois (c286185c) |
|---|---|---|
| `dist/` | continha `tools/` e `design-lab/` servidos estaticamente pelo nginx/Express sem auth | `copyPublicDir:false` + plugin `copy-public-assets` exclui ambos; `dist` não contém os diretórios |
| nginx (`birthhub360.conf`) | `try_files` podia servir qualquer arquivo de `dist` | `location ~* ^/(tools|design-lab)(/|$)` → proxy para Express :3024 |
| Express (`frontend.ts`) | mounts autenticados liam `public/` (dev) / `dist/` (prod) | ambos os branches leem `public/{tools,design-lab}` com `Cache-Control: private, no-store` após `authenticateToken` |
| Service worker | assets protegidos podiam entrar no precache/runtime cache | `NetworkOnly` same-origin para `/tools|/design-lab`; `navigateFallbackDenylist` cobre query string |
| Imagem Docker | `dist` ia para o runner | runner recebe `public/tools` e `public/design-lab` explícitos (Dockerfile linhas ~97-98) — conteúdo protegido vive na imagem, fora de `dist` |

## 2. Topologias e impacto

- **Nginx + bare-metal/VM** (conf em `nginx/birthhub360.conf`, app em :3024): caminho completo validado em laboratório (`gate-linux-live-nginx-final.log`: anônimo 401, autenticado 200, `private, no-store`). Requer que o `public/` do checkout/deploy esteja presente no host — na imagem Docker já está garantido.
- **Fly.io** (`fly.toml`, Dockerfile direto): Express serve `public/` autenticado; sem nginx. Funciona porque a imagem carrega `public/tools|design-lab`.
- **Vercel** (`vercel.json`): `deploymentEnabled:false`; saída é `dist` estático com rewrite para `index.html`. **Não existe Express na Vercel** — `/tools/*` retornará `index.html` para todos (funcionalidade indisponível, sem vazamento). Decisão pendente: aceitar indisponibilidade ou prover função/rewrites autenticados. NÃO publicar baseline visual nova para esconder isso.
- **Render** (`render.yaml` citado em comentários do Dockerfile): não usa este Dockerfile; validar `public/` no build command/start command do serviço antes do rollout.

## 3. Pré-requisitos de staging (checklist)

1. Build da imagem em daemon disponível (neste ambiente NÃO há daemon local; contextos docker apontam para host remoto sob remediação separada — não usar). Verificar no CI ou staging: `docker build` EXIT 0 e `docker run` com `public/tools` e `public/design-lab` presentes em `/app/public/` e `dist/tools`, `dist/design-lab` ausentes.
2. Requisição anônima `GET /tools/<arquivo>` → 401; autenticada → 200 com `Cache-Control: private, no-store`.
3. `GET /design-lab/<arquivo>` idem.
4. SPA, `/favicon.ico`, `/health/live`, `/app/tools` → 200.
5. Service worker novo: `navigateFallbackDenylist` ativo; reload de `/tools/x?y=1` não cai no `index.html` do SW.
6. nginx efetivo do host de staging contém o bloco `location ~* ^/(tools|design-lab)` (o conf do repo é a fonte; o conf instalado pode divergir — comparar).
7. Certificar que nenhum artefato antigo (`dist` de build anterior, cópias de `public/tools` em CDN/bucket estático) continua servindo os arquivos sem auth.

## 3.1 Procedimento reproduzível — validação da imagem Docker

**Impedimento atual:** não há daemon Docker local neste ambiente (apenas CLI/Compose via WinGet; os contextos `samsung`/`birthhub-remote` apontam para `tcp://192.168.0.116:2375` — host sob remediação separada, PROIBIDO usar). Build real exige daemon isolado autorizado (CI runner, staging ou Docker Desktop local).

Com daemon disponível, executar em checkout de `c286185c`:

```bash
docker build -t birthub360:p0-07-c286185c .

# 1. Composição — dist limpo, public protegido presente
docker run --rm --entrypoint sh birthub360:p0-07-c286185c -c \
  'test ! -e /app/dist/tools && test ! -e /app/dist/design-lab && \
   test -d /app/public/tools && test -d /app/public/design-lab && echo COMPOSITION_OK'

# 2. Boot + auth flow (subir PG/Redis de teste ou apontar env de staging)
docker run -d --name b360-p007 -p 3024:3024 \
  -e DATABASE_URL=... -e REDIS_URL=... -e BETTER_AUTH_SECRET=... \
  birthub360:p0-07-c286185c
sleep 30
curl -s -o /dev/null -w '%{http_code}' http://localhost:3024/tools/   # esperado 401
curl -s -o /dev/null -w '%{http_code}' http://localhost:3024/design-lab/ # esperado 401
curl -sI http://localhost:3024/health/live                          # esperado 200
# autenticado: cookie de sessão Better Auth → esperado 200 + Cache-Control: private, no-store
```

**Verificações nginx/CDN (somente leitura):** comparar `nginx/birthhub360.conf` versionado com o conf efetivamente instalado no host (`nginx -T`), e confirmar que CDN/reverse proxy não tem regra própria para `/tools|/design-lab` que contorne o Express.

## 4. Rollback

- Reverter para imagem/build anterior (sem os commits b96f3fd5/c286185c) OU redeploy da versão anterior do `dist` + conf nginx anterior.
- Atenção: reverter reabre o bypass estático — só aceitável como medida de incidente, com ciência do risco.
- Service workers já atualizados não voltam sozinhos; clientes com SW antigo podem reter precache de `/tools` até nova atualização — ver §5.

## 5. Caches legados e janela de transição

- SW antigo (registerType autoUpdate) pode ter precache de `**/*.html` que inclui `/tools/*.html`. O novo SW usa `NetworkOnly` para esses paths, mas **não há `cleanupOutdatedCaches` configurado** — entradas antigas de Cache Storage podem persistir em navegadores até eviction.
- CDN/edge caches: `private, no-store` só vale para respostas novas do Express; objetos já cacheados em CDN precisam de purge/invalidation das URLs `/tools/*` e `/design-lab/*` no rollout.

### Avaliação técnica — `workbox.cleanupOutdatedCaches`

| Aspecto | Avaliação |
|---|---|
| Alcance | Remove caches de **versões antigas** do SW na ativação do novo (prefixo `workbox-` por padrão). Não toca em dados do app, IndexedDB ou localStorage. |
| Segurança | **Positivo**: apaga o precache legado que pode conter `/tools/*.html` — fecha a janela de exposição residual offline. |
| Persistência | Sem ele, entradas antigas persistem até eviction do browser — janela indeterminada. |
| Risco de regressão | Baixo: só afeta caches Workbox; assets atuais são re-precacheados pelo novo SW. Risco real = primeiro load pós-update pode repedir assets (miss de cache) — impacto de performance pontual, não funcional. |
| Rollback | Reverter `vite.config.ts` e rebuild — caches novos são versionados por revisão do SW; clientes com SW novo manteriam caches até próxima atualização. |
| Recomendação | **Adotar em follow-up** como hardening P0-07 (mudança de 1 linha em `vite.config.ts` → `workbox: { cleanupOutdatedCaches: true }`). NÃO aplicar neste candidato — exige rebuild, novo SW e revalidação dos gates visuais/E2E. Registrar como pendência de decisão. |

## 6. Testes E2E/integração exigidos em staging

- Fluxo anônimo→login→acesso `/tools` e `/design-lab` (Better Auth real).
- Assets referenciados pelas páginas protegidas (CSS/JS/imagens) também passam pelo mount autenticado — validar sub-recursos.
- Query strings e encoding (`/tools%2F`, `//tools`, case variants) contra a guarda anti-bypass.
- Smoke do SW: instalação, update e comportamento offline das rotas protegidas.
