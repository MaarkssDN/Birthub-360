# Handoff — Achados de código dormente/órfão e deriva documental (BIRTH FORGE)

De: Agente 00 (orquestração B360-MISSAO-BIRTH-FORGE-001)
Para: Squads 20 (Ciro/Pina), 27 (Vic), 70 (Orion) e 90 (Safira)
Onda: BIRTH FORGE (pesquisa 100 IDs, modo LEITURA — nenhuma correção autorizada)
Status: ABERTO
Prioridade: P2 (higiene) / P1 (drift documental de segredos)
Data: 2026-12-04

## Achados (evidência em `.agents/birth-forge/reports/` e `O01-CONSOLIDADO.md`)

### 1. `src/features/temporal-workers/` importa `@temporalio/*` ausente de package.json
- Código dormente/imports quebrados — mesmo padrão do bug `crawlee`.
- Destino provável: Squad 20/Pina (runtime/workers) — decidir: declarar deps, isolar ou remover.

### 2. `entitlements/checker.ts` sem consumidor encontrado
- Módulo de verificação de entitlements órfão (grep sem call sites).
- Destino: Squad 27/Vic — confirmar se é dead code ou integração pendente.

### 3. `policies/authz.rego` órfão — zero referências
- Policy OPA de 25 linhas sem nenhum consumidor no repo.
- Contexto: síntese BF-O07-S05 concluiu que OPA é o caminho de menor custo para
  autorização externa SE houver requisito; hoje é código morto. Decisão de
  adotar/remover pertence a Squad 90/97 (Rocco) + 20.

### 4. `csv.parser.ts` órfão
- Parser sem referências — Squad 28/Milo (importação) avaliar remoção ou uso.

### 5. `SECRETS_MANAGER_MIGRATION.md` com drift Render → EC2
- Runbook de migração de segredos aponta para Render, mas produção real é
  AWS EC2 (`deploy-ec2.sh`). Doc desatualizado induz erro operacional.
- Destino: Squad 90/Safira (98) — corrigir doc ou reescopar para Infisical
  (candidato 61 classificado INTEGRAR/P1 na síntese S05, condicionado a
  decisão F1 + correção deste drift).

### 6. Superset/Chatwoot/casdoor/infisical containers provisionados sem consumo
- `docker-compose.services.yml` sobe serviços que nenhuma rota/worker usa.
- Decisão por candidato já tomada na síntese O07; containers órfãos devem ser
  removidos ou formalmente adotados — Squad 90/93 (Max).

## Relação com gates

Nenhum item acima autoriza implementação. São débitos preexistentes
registrados para os owners; correções seguem ciclo normal de missão,
independentemente dos gates F1–F5 da BIRTH FORGE.
