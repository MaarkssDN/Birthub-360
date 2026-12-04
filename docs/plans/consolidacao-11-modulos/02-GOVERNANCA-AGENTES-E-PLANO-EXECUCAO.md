# 02 — Governança dos Agentes, Mapa de Dependências, Roadmap Único e Homologação

**Data:** 2026-11-27 · **Status:** **NO-GO GLOBAL MANTIDO**  
**Princípio:** Coordenação única, backlog único, matriz de propriedade única, roadmap único.

---

## 1. Matriz dos 131 Agentes e 20 Células Funcionais (Disponibilidade Real)

| Camada | Quantidade | Fonte Verificada | Estado Real | Observação Operacional |
| :--- | :---: | :--- | :--- | :--- |
| **Agentes Documentados (Numerados)** | **131** (`00`–`130`) | `AGENTS.md` §3 + `.agents/MATRIZ_PROPRIEDADE.md` | Documentados | Squads 00–90 (100 agentes de domínio) + Squad 100 (`100`–`130`, recuperação e qualidade). |
| **Prompts Configurados** | **168 arquivos** | `.agents/prompts/` (11 pastas de squad + `legacy_v1`) | Configurados | Disponíveis para invocação em sessões isoladas. |
| **Células Funcionais** | **20** (`AUD-01..10`, `GIT-01..10`) | `.agents/squads/audit-independent/` & `git-integration-operations/` | Documentadas (Coordenação pendente ratificação) | Não criam novos IDs; mobilizam agentes `00`–`130`. |
| **Registrados no Agent Bus (`roster.json`)** | **26** (`origin/main`) / **57** (`HEAD` local) | `.agents/bus/roster.json` | Parcial (Dívida `SQ100-05`) | Squads 10–90 nunca foram registrados no Bus local. |
| **Efetivamente Executados / Ativos Agora** | **0 em execução** | Diretiva atual | Congelado (NO-GO) | Nenhum worker ativo. Limite futuro máximo de **8 workers simultâneos** condicionado a isolamento comprovado (worktree, `node_modules`, portas, DB/schema, ownership). |

### Distribuição de Responsabilidades por Domínio
- **Coordenação Global:** `00 — Astra` (orquestração geral) e `100 — Catarina` (recuperação/estabilização Squad 100).
- **Auditoria Independente (Gate):** `09 — Silas` + `Squad AUD` (coordenação proposta: `01 — Ória`). Proibido auditar a própria entrega.
- **Integração Git:** `Squad GIT` (coordenação proposta: `94 — Tess`). Só integra candidatos com parecer `APROVADO NO ESCOPO` vinculado ao SHA exato.
- **Domínios de Produto:** Squad 10 (Dados/RLS), Squad 20 (Core Backend/Billing/Filas), Squad 30 (Identidade Unificada/DS), Squad 40 (P01–P05, M11), Squad 50 (P02/P07 Conectores), Squad 60 (P08 Voz/Omnichannel), Squad 70 (P06 IA/RAG/FinOps), Squad 80 (M10 Mobile/Field Sales), Squad 90 (Infra/SecOps/CI).

---

## 2. Mapa de Dependências e Caminho Crítico

```
[1. Conferência (FEITO)] ──▶ [2. Preservação Delta + Consolidação Git (Onda 8 -> main)]
                                       │
                                       ▼
                     [3. Ratificação AUD/GIT + Decisões D-01..D-08 / D1..D5]
                                       │
          ┌────────────────────────────┼────────────────────────────┐
          ▼                            ▼                            ▼
[4A. Segurança, TLS,       [4B. Destravamento Seguro    [4C. Identidade Unificada
 LGPD, SQ100-01/03/04]      P08 (503 MODULE_NOT_READY)]  Etapas 02-04 (Piloto)]
          │                            │                            │
          └────────────────────────────┼────────────────────────────┘
                                       ▼
             [5. Conclusão Funcional dos 11 Módulos + Wiring Pendências]
                                       │
                                       ▼
         [6. Identidade Unificada (Expansão) + A11y WCAG AA + Performance/Carga]
                                       │
                                       ▼
        [7. Homologação Integral (24 Eixos no SHA) + Auditoria AUD/Silas + GIT + GO/NO-GO]
```

**Caminho Crítico (Bloqueadores em Série):**
1. **Integração Onda 8 → `main`** + triagem de PRs #547/#549 e `SQ100-01` (`fb6d5f201e`) → define a **única base verdadeira**.
2. **Isolamento de Worktrees e Resolução `SQ100-03`/`SQ100-04`** → destrava desenvolvimento paralelo seguro na nuvem.
3. **Saneamento de Segurança/LGPD (D3, SSRF, Quotas FinOps 80%/100%)** → pré-requisito para destravar módulos e IA.
4. **Destravamento controlado dos 503 (`voice-hub`, `outbound`, `dialer-3cx`)** + **Conclusão M10 (`/app/field-sales`) e M11 (remoção de iframes)** → fecha o escopo funcional dos 11 módulos.
5. **Reconciliação DS (Aurora v3.2 × V2 × Lotes) na tela piloto `CentralModulesHome`** → evita retrabalho visual antes de expandir para os 11 módulos.
6. **Homologação Integral vinculada ao SHA exato** → único caminho para levantar o **NO-GO GLOBAL**.

---

## 3. Roadmap Único de Execução (14 Fases Consolidadas)

*Reorganiza as 7 ondas propostas e as 10 etapas da Identidade Unificada dentro do fluxo único de governança:*

| Fase | Nome | Escopo Consolidado | Responsáveis | Critério de Saída |
| :---: | :--- | :--- | :--- | :--- |
| **01** | **Conferência do Estado Real** | Reconciliação `origin/main` vs `8b4d92729e`, PRs, Onda 8, SQ100-01..05 | Astra (00) | **CONCLUÍDA nesta entrega** |
| **02** | **Preservação (Onda 0 Absorvida)** | Conferência de deltas posteriores em `D:\PRESERVACAO\` e tags/bundles | GIT-02 / Bruno (19) | Manifestos 100% íntegros |
| **03** | **Consolidação Git** | Integrar `integracao/onda-8` em `main`; triar #545–#549 e `fb6d5f201e`; definir candidata base única | Squad GIT + AUD | Base única limpa com SHA registrado |
| **04** | **Ratificação da Governança** | Ratificar coordenadores AUD/GIT; responder D1–D5 e D-01..D-08; decidir `SQ100-05` | Orquestrador Humano | Decisões assinadas |
| **05** | **Segurança & Infra Crítica** | TLS estrito (D3), retenção LGPD (DPO), SSRF P02, quotas FinOps 80%/100% (D4), RBAC `/app/usage` | Squads 10, 20, 90, 07/08 | Testes negativos verdes |
| **06** | **Destravamento Seguro (503)** | Comprovar `voice-hub`, `outbound`, `dialer-3cx` (12 requisitos cada) antes de remover `MODULE_NOT_READY` | Squads 60, 40, 20 + AUD | Parecer AUD por módulo |
| **07** | **Conclusão dos 11 Módulos** | P01–P08 + M09–M11: P05 (P10/P50/P90, What-If), P07 (inbound email), M10 (`/app/field-sales`, `SQ100-03`), M11 (React nativo sem iframes) | Squads 40, 50, 60, 70, 80 | Todos os `AC-*` atendidos |
| **08** | **Wiring das Fundações** | `copiloto-ia` na rota `/app/copiloto_ia`, `round-robin.ts` na UI, `WorkspaceRenderer` sem placeholder, `settings_*` enforcement | Squads 40, 70, 30 | Zero feature órfã sem wiring |
| **09** | **Identidade Visual Unificada** | Etapas 02–08 do plano `docs/design/identidade-unificada/`: tokens L1–L6, reconciliação V2, Aurora v3.2, piloto `CentralModulesHome`, expansão | Squad 30 (Célia 33) | Aprovação visual humana do piloto + expansão |
| **10** | **Qualidade, A11y & Performance** | WCAG 2.2 AA (axe-core, teclado, gráficos), `k6` carga, PWA precache, Mobile Android/iOS | Squads 00, 30 (Ari 34), 80 | Zero violações serious/critical; p95 < 200ms |
| **11** | **Homologação Integral** | Execução dos 24 eixos de evidência vinculados ao SHA candidato (nuvem + executor local Windows + Catarina) | Squad 100 + Squad 00 | Dossiê completo no SHA |
| **12** | **Auditoria Independente** | Verificação integral pelo Squad AUD (`AUD-01`..`AUD-10`) + parecer final do Agente 09 (Silas) | Squad AUD + Silas (09) | `APROVADO` sem ressalvas bloqueantes |
| **13** | **Integração Autorizada** | Merge controlado pelo Squad GIT (`GIT-08`..`GIT-10`) | Squad GIT | SHA integrado documentado |
| **14** | **Decisão Humana GO / NO-GO** | Validação final de release, backup/restore/rollback e autorização de produção | Orquestrador Humano | **GO** ou retorno à coordenação |

---

## 4. Planejamento de Homologação Integral (24 Eixos Vinculados ao SHA)

Nenhuma aprovação será emitida apenas com testes unitários. A candidata final deve anexar logs e artefatos vinculados ao **mesmo SHA** para:
1. `TypeScript` (`tsc --noEmit`) · 2. `Biome` (lint + format) · 3. `Testes Unitários` · 4. `Testes de Integração` · 5. `Playwright E2E` · 6. `OpenAPI` (Schemathesis / contract diff) · 7. `RBAC` (testes positivos/negativos) · 8. `RLS` (isolamento cross-tenant) · 9. `Segurança` (SSRF, TLS, Semgrep, npm audit) · 10. `LGPD` (PII, consentimento, DSR, retenção) · 11. `Acessibilidade` (WCAG 2.2 AA, axe-core, teclado) · 12. `Persistência Real` (PostgreSQL sem mocks) · 13. `Jornadas Completas` (`JOR-01`..`JOR-20`) · 14. `Build` (produção) · 15. `PWA` (`verify:pwa-precache`) · 16. `Performance` (Web Vitals / Lighthouse) · 17. `Testes de Carga` (`k6`) · 18. `Compatibilidade Mobile` (Capacitor Android/iOS + offline) · 19. `Backup` · 20. `Restore` · 21. `Rollback` · 22. `Observabilidade` (logs/métricas/OTel) · 23. `Resiliência` (DLQ, retry, circuit breaker) · 24. `Auditoria Independente` (Squad AUD + Silas 09).

---

## 5. Matriz de Riscos Principais

| Risco | Severidade | Mitigação |
| :--- | :---: | :--- |
| Abrir nova branch/trabalho sobre `8b4d92729e` perdendo 1.173 commits de `origin/main` | **CRÍTICA** | Consolidar `origin/main` + `integracao/onda-8` primeiro; aplicar patch Aurora (`D:\PRESERVACAO\`) em worktree limpa dessa base. |
| Remover gates `503 MODULE_NOT_READY` sem isolamento multi-tenant | **CRÍTICA** | Manter bloqueio 503 até cumprimento dos 12 critérios + parecer AUD-03/AUD-02. |
| Manter dois Design Systems paralelos (V2 × V1/Aurora) | **ALTA** | Reconciliar `ui/v2` via Etapa 03 da Identidade Unificada antes da expansão. |
| Concorrência sem isolamento (`node_modules`/DB/worktree compartilhados) | **ALTA** | Preflight obrigatório (Protocolo §4); máximo 8 workers com independência comprovada. |
| Falta de conexão Google Drive impedir rastreabilidade externa | **MÉDIA** | Conectar `gdrive`/`gdocs` antes da Fase 03 para espelhar os documentos oficiais. |

---

## 6. Próxima Ação Exata de Cada Squad (Somente Após Autorização Humana)

- **Orquestrador Humano:** Responder decisões pendentes (ratificação AUD/GIT, autorização Onda 8 → `main`, `SQ100-05`, D-01..D-08, conectar Google Drive).
- **Squad GIT (`94 — Tess`):** Preparar e executar (mediante autorização) merge da `integracao/onda-8` (`564844ee44`) em `main`, triagem dos PRs #545–#549 e criação da worktree limpa base.
- **Squad AUD (`01 — Ória` / `09 — Silas`):** Auditar PRs #547, #549 e `fb6d5f201e` (`SQ100-01`) sobre a nova `main`.
- **Squad 100 (`100 — Catarina`):** Coordenar saneamento de `SQ100-03` e `SQ100-04` e preparar plano de homologação conjunta Windows + nuvem.
- **Squad 30 (`30 — Violeta` / `33 — Célia`):** Executar Etapas 02–04 da Identidade Unificada (tokens L1–L6, reconciliação V2 × `agente/33-componentes-base` × Aurora patch, piloto `CentralModulesHome`) em worktree isolada.
- **Squad 40 (`40 — Ravi`):** Fechar P01 (comparação propostas, a11y Kanban), P03 (KPIs/persistência sem seed, wiring `round-robin.ts`), P05 (P10/P50/P90, What-If, calibração) e M11 (substituir iframes por React nativo).
- **Squad 50 (`50 — Atlas`):** Implementar worker inbound de e-mail + pausa de cadência e substituir/ocultar stubs externos em P07.
- **Squad 60 (`60 — Aurora`):** Completar os 12 requisitos de P08 (`voice-hub`, `outbound`, `dialer-3cx`) para destravamento controlado dos 503.
- **Squad 70 (`70 — Orion`):** Wiring da UI de `copiloto-ia`, HITL, quotas FinOps (80%/100%), evals e observabilidade `SwarmAuditLog`.
- **Squad 80 (`80 — Navi`):** Implementar Cockpit Web `/app/field-sales`, roteiro, check-in/geolocalização LGPD e validar Capacitor Android/iOS.
- **Squad 90 (`90 — Hélio`) & Squad 10 (`10 — Mara`):** Enforcement TLS estrito, retenção LGPD, backup/restore/rollback e testes de carga `k6`.

---

## 7. Estimativa Fundamentada do Esforço Restante

*Baseada no delta real verificado sobre `origin/main` (`9dbb4445c9`) — não sobre o diagnóstico obsoleto de `8b4d92729e`:*
- **Consolidação Git & Governança (Fases 02–04):** ~1–2 dias (alta alavancagem: `integracao/onda-8` já está aprovada por Silas).
- **Segurança, Wiring & Correções SQ100 (Fases 05 & 08):** ~3–5 dias.
- **Destravamento P08 (Voice Hub / Outbound / 3CX) + Worker Inbound P07 (Fase 06 + parte 07):** ~5–8 dias (maior risco técnico de integração e compliance).
- **Conclusão Funcional P05 (P10/P50/P90 + What-If), M10 (`/app/field-sales`) e M11 (remoção de iframes) (Fase 07):** ~6–9 dias (paralelizável por squad após base limpa).
- **Identidade Unificada Etapas 02–08 (Fase 09):** ~4–6 dias (patch Aurora v3.1 e plano v3.2 já prontos).
- **Homologação Integral 24 Eixos + Auditoria AUD/Silas (Fases 10–14):** ~3–5 dias.
- **Total estimado em execução paralela controlada (até 8 workers isolados):** **~3 a 4 semanas** até candidato elegível a **GO**, contra 6–8 semanas caso se partisse erroneamente da base `8b4d92729e`.
