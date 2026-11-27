# HANDOFF TÉCNICO: Squad 100 (Catarina) → Squad 40 (Ravi / Lívia) & Squad 00 (Téo - Agente 04)
**Data:** 2026-11-26  
**Contexto:** Saneamento de Gates Remotos e Desbloqueio da Upstream `origin/main`  
**Status do Saneamento Squad 100:** Concluído no SHA `d0e031af81` (Parecer Agente 09 Silas APROVADO).  
**Bloqueadores Restantes na Upstream `origin/main`:** Regressões introduzidas pela Onda 7 (PR 541 / commit `45b8e16e52`).

---

## 1. Diagnóstico das Quebras de Integração no CRM

No commit `6069e6ae31` (POS3-42 / Agente 42), foram adicionadas guardas de integridade em `src/features/crm360/infra/PrismaCrm360Repository.ts` (linhas 433-441):

```typescript
const expectedEntity =
  previousLead.funnel === LeadFunnel.Lead ? CrmPipelineEntity.Lead : CrmPipelineEntity.Negocio;
if (stage.pipeline.entity !== expectedEntity) {
  throw new AppError(
    `Transição de estágio inválida: a etapa "${stage.name}" pertence a um pipeline do tipo ` +
      `"${stage.pipeline.entity}", incompatível com o funil "${previousLead.funnel}" do registro.`,
    400,
  );
}
```

Essa guarda é tecnicamente correta para as regras de negócio do produto: um registro com funil `Lead` não pode ter seu estágio alterado para uma etapa de pipeline de `Negocio` sem que antes ocorra a conversão formal por `convertLead`.

No entanto, suítes de teste de integração pré-existentes criavam registros com funil padrão `Lead` e tentavam movê-los diretamente para etapas de `Negócio`, gerando erro 400.

---

## 2. Ajustes Necessários nas Suítes de Teste

### A. `tests/integration/dealClosureGate.test.ts` (Linhas 29-45 e 166-225)
- **Problema:** A função `seedLead()` cria o registro sem definir o campo `funnel`, que assume o default `LeadFunnel.Lead`. Os testes do gate CYC-007 movem o registro para as etapas `ganho` e `nova-oportunidade`, que pertencem a um pipeline do tipo `Negocio`.
- **Solução:** Permitir parâmetro `funnel` em `seedLead(status = 'Lead_Recebido', funnel = LeadFunnel.Negocio)` ou instanciar os registros do teste CYC-007 explicitamente como `funnel: LeadFunnel.Negocio`.

### B. `tests/integration/rbac-e2e-crm-operations.test.ts` (Linhas 114-123)
- **Problema:** O teste cria um lead via `createTestLead()` (`funnel: Lead`), mas obtém uma etapa de negócio via `firstDealStageId()`, disparando o erro 400 na rota `PUT /records/:id/stage`.
- **Solução:** Utilizar uma etapa de funil de Lead (ex.: `firstLeadStageId()`) para registros de lead, ou criar um Deal de teste (`createTestDeal()`) para validar movimentações no pipeline de oportunidades.

### C. `tests/integration/crm-stage-transitions.test.ts` (Linha 289)
- **Problema:** Reentrância e transição entre etapas sem alinhamento de funil.
- **Solução:** Adequar a massa de teste para respeitar o ciclo de vida Lead → Conversão → Negócio.

---

## 3. Correção de Formatação (Biome / Prettier)
- **Problema:** O step `Run Prettier check` no CI executa `npm run format:check` (`biome format src`), que encontrou 26 arquivos desalinhados introduzidos na fusão da Onda 7.
- **Solução:** Executar `npm run format` (`biome format --write src`) na branch de integração da Onda/Main para consolidar a conformidade de estilo.

---

## 4. Estado de Liberação
- O Squad 100 mantém o veredito oficial **NO-GO** até que os domínios proprietários realizem os ajustes acima, possibilitando uma integração limpa e sem quebras em cascata.
