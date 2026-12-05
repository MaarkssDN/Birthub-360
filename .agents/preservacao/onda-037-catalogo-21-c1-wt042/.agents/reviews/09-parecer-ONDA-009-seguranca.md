# PARECER 09-SILAS — ONDA-009 · Segurança e Compliance (8 tarefas, execução 28–29/11)

- **Auditor:** Agente 09 (Silas) — auditoria independente, somente leitura
- **Data:** 2026-11-29
- **Objeto auditado:** `RELATORIO-CONSOLIDADO-ONDA-009.md` + relatórios T01–T08 + evidências `evidencias-T07/` + branch `fix/onda009-trivy-waivers-20261129` @ `746f15a354f509542be5c8072b8233be6cca8189` (base `ae395c348e`)
- **Contexto:** onda EXECUTADA_COM_RESSALVAS; pendências centrais aguardam deliberação humana. Status por tarefa declarado: T01/T05/T06/T08 CONCLUÍDA; T02/T03/T04/T07 PARCIAL.

## Veredito da onda: **APROVADO COM RESSALVAS**

## Verificação independente

| Verificação | Resultado |
|---|---|
| Relatórios e evidências | ✅ 8 relatórios + consolidado existem; matriz de status honesta (PARCIAL onde há bloqueio real) |
| Fatos novos declarados | ✅ Corroborados por trabalho posterior: V-01/V-02 (PII em AuditLog/DLQ) foram de fato corrigidos pela ONDA-029-T03 (`991efe6f83`) citando "V-01/V-02, ONDA-009-T06"; secret scanning/dependabot ativados via API é reversível e coerente |
| Branch `fix/onda009-trivy-waivers-20261129` | ⚠️ **Defeito provado:** `.trivyignore.yaml` reduzido a 3 ids (picomatch) e `allow-ghsas` alinhado, **mas `pnpm-lock.yaml` mantém `effect@3.20.0` e `pnpm-workspace.yaml` não tem override** → GHSA-7589-6fvf-x4pw permanece explorável e o waiver foi removido → **`trivy fs`/`trivy-fs-pr-gate` falhará se esta branch for mergeada como está**. Versão ONDA-029 (`04a6b5d2a3`) é semanticamente superior (effect@3.22.5 na origem + matriz de evidências). |
| `trivy-pr-gate.test.ts` | ✅ A ONDA-009 ajustou o teste do gate para o novo ignore list — artefato que a ONDA-029 **não possui** e deve portar se sua versão for canônica |
| T04 — falha `tenant-scoping-parity.test.ts` | ✅ Plausível e bem documentada (SwarmAuditLog fora de TENANT_INJECTED_MODELS; drift vs origin/main) — handoff Squad 10 correto |

## Itens

| Item | Veredito | Fundamento |
|---|---|---|
| T01 Plano fechamento Docker 2375 | **g** | Plano versionado em `infrastructure/security/` + runbook de rotação; execução é ação humana — escopo cumprido. |
| T02 Auditor independente runtime distinto | **y** | Proposta completa; DEC-H06 pendente — depende de deliberação, não de código. |
| T03 Repo privado + secret scanning | **y** | scanning/push-protection/dependabot ativados; **repo segue PUBLIC** — pendência central aberta (ação humana). |
| T04 Auditoria RLS/tenant cross-tenant | **y** | Estático+unitário ok (99/100); teste dinâmico BLOQUEADO sem banco — honesto; 1 falha real documentada com handoff. |
| T05 Recheck inventário LGPD B-13 | **g** | Inventário atualizado com §4 e divergências D-01..D-05 registradas. |
| T06 Sanitização PII em logs/dumps | **g** | Auditoria completa: V-01..V-06 classificados; V-01/V-02 confirmados por correção real posterior (ONDA-029-T03). |
| T07 npm audit + trivy pré-gate | **y** | npm audit ok; trivy indisponível (Docker parado) — declarado. **Ressalva grave:** branch de waivers produzida tem defeito effect@3.20.0 × waiver removido → **NÃO MERGEAR**; aguardar deliberação ONDA-009×ONDA-029. |
| T08 Parecer de segurança consolidado | **g** | 10 riscos residuais R-01..R-10 entregues; base correta para priorização. |

## Diagnóstico ao Agente 00

- **Onda/Tarefa:** ONDA-009 / T07 (+ duplicidade com ONDA-029-T01) · **Arquivo:** `fix/onda009-trivy-waivers-20261129` (`.trivyignore.yaml`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`) · **SHA:** `746f15a354…`
- **Problema:** waiver de `effect` removido sem correção na origem → gate trivy falharia; branch não deve ser mergeada.
- **Correção necessária:** deliberação formal — recomendo canonizar `onda-029/waivers` (`04a6b5d2a3`) e portar `trivy-pr-gate.test.ts` da ONDA-009 para ela.
- **Teste obrigatório:** `trivy fs` + `vitest run tests/unit/security/trivy-pr-gate.test.ts` na branch escolhida.
- **Responsável:** Agente 00 (deliberação) → executor designado.
