# HANDOFF 00 → SQUAD 10 (MAARA/Pietro) — ACHADOS CORRELATOS ONDA-033/007 (30/11)

De: Agente 00 (Astra) · Para: Squad 10 — dados/banco (10-Mara coordena; 11-Pietro schema) · Data: 2026-11-30
Natureza: roteamento de achados — o Agente 00 não corrige dentro da ONDA-007/033; cada item vira pendência do domínio.

## Achados a triar (evidência: RELATORIO-FASE-P1-V5-COORDENACAO-20261130.md §3/§4)

1. **PEND-033-T06-01 — `prospectordb` vazio vs `DATABASE_URL`**: o banco canônico `prospectordb` está vazio; schema real observado em `prospectordb_test` (achado do backup drill da ONDA-033). Impacta: qualquer onda que dependa de dados/seed real (009, 016, 027, 029). Ação sugerida: definir DATABASE_URL canônico + seed/migração do schema real. Dono: Squad 10.

2. **PEND-033-T03-02 — tabela `public.FeatureFlag` inexistente, P2021 no boot**: app falha no boot por tabela ausente — migração pendente ou modelo órfão. Ação: reconciliar `prisma/schema.prisma` × migrations (11-Pietro) e decidir criar a tabela ou remover o model. Dono: 11-Pietro / 12-Vera.

3. **PEND-033-T03-03 — Redis "disabled" no readiness**: health check reporta Redis desabilitado apesar de container healthy — verificar config do app (env `REDIS_*`/feature flag) vs container `birthhub_redis`. Pode ser config intencional ou bug de wiring. Dono: Squad 10/17-Remo.

4. **Divergência de caminho antigo do OmniRoute**: registrava config em caminho legado — **OBSOLETO** pela diretriz OpenRouter/Kimi (PEND-026); apenas registro, sem ação.

## Observação de ambiente
App `:3024` DOWN (processo de sessão, não container). Worktree designada para servir o app: `candidata-integrada-20261129` — ver decisão registrada no PEND-025/estado global v3.2. Os achados acima afetam diretamente a capacidade de subir o app.
