# Superset — Lote A (interno, dado sintético)

Item 13/15 da fila de 15 itens · ID `MSG-20261214-0013` · Malu 49 (BI Comercial e Cohort Analytics)

## O que é

Validação local de dashboards de BI/cohort no Apache Superset usando
**somente dado sintético**. O Superset já está definido como ferramenta
interna opt-in no overlay `docker-compose.services.yml` (dono: Max 93 —
este lote **não** altera compose; ajuste nele só via handoff ao Max).
Nenhuma rota da aplicação depende do Superset e ele não entra em produção
(`docker-compose.oci.yml` / `render.yaml`). Referência: `docs/deploy/README.md` §6.1.

**Lote B (dado real) segue bloqueado** até as pré-condições de Íris 07
(Privacidade/LGPD) e Mara 10 (Dados & Persistência). Nada aqui lê banco,
tenant real ou credencial real.

## Dataset sintético

- Gerador determinístico: `syntheticCohortSeed.ts`
  (`generateSyntheticCohortSeed`, semente padrão 49, janela padrão de
  12 meses encerrando em 2026-11, teto de 36 meses).
- Formato compatível com `DailyCohortRollupRow` de `../cohort.service.ts`,
  acrescido do marcador `synthetic: true` e do dataset
  `superset-lote-a-synthetic-cohort` em **todas** as linhas (isolamento
  real × sintético, B-06). Tenant fictício: `synthetic-tenant-lote-a`.
  Sem PII: só contagens e valores agregados inventados.
- Exportação para upload manual: `syntheticCohortSeedToCsv(...)` gera CSV
  com a coluna `synthetic` visível no Superset.
- Testes: `syntheticCohortSeed.test.ts` (vitest, entra em `test:unit` pelo
  padrão `src/**/*.test.ts`) — determinismo, invariantes, marcador e CSV.

## Subida e validação local (loopback)

Pré-requisito: Docker local. Sem Docker, esta etapa é **NÃO EXECUTADA** —
o dataset e os testes acima continuam válidos sem subir o Superset.

1. Defina no `.env` local apenas os **nomes** esperados pelo init
   (`SUPERSET_ADMIN_USERNAME` / `SUPERSET_ADMIN_PASSWORD`) com valores
   locais descartáveis — nunca segredo real, nunca commitado.
2. Primeiro acesso (uma vez): cria migrations + admin do Superset.

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.services.yml --profile tools run --rm superset-init
   ```

3. Suba o overlay opt-in e abra http://localhost:8089 :

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.opensource.yml -f docker-compose.services.yml up -d
   ```

4. Healthcheck documentado do Superset: `GET /health` no mesmo host/porta.
5. No Superset, faça upload do CSV gerado a partir do seed sintético e
   monte o dashboard de cohort (retenção = `retained_customers /
   active_customers`, MRR e churn em centavos). Confira que a coluna
   `synthetic` está `true` em todas as linhas antes de compartilhar
   qualquer captura — dashboard do Lote A nunca representa cliente real.

## Limites

- R$ 0, produção NO-GO, só loopback/sintético.
- Sem push/PR/merge por conta própria: publicação é da Tess 94 e merge só
  pela regra 007 (G4 do Silas 09 aprovado + CI verde no head exato).
- Qualquer ajuste em `docker-compose*.yml` é handoff para o Max 93;
  qualquer passo rumo a dado real é Lote B e exige Íris 07 + Mara 10.
