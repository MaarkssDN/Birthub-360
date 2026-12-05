# PARECER 09-SILAS — ONDA-034 · Saneamento Sistêmico de Código Órfão

- **Auditor:** Agente 09 (Silas) — auditoria independente, somente leitura
- **Data:** 2026-11-29
- **Objeto auditado:** `RELATORIO-CONSOLIDADO-ONDA-034.md` + `INVENTARIO-ORFAOS.csv` (74 linhas) + **6 commits em branches `onda-034/t03-contratos` e `onda-034/t04-consolidar` produzidos por sessão paralela** (o consolidado declara "sem commits" — desatualizado)

## Veredito da onda: **APROVADO COM RESSALVAS**

## Verificação independente

| Verificação | Resultado |
|---|---|
| Inventário único | ✅ `INVENTARIO-ORFAOS.csv` deduplicado (~60 itens), classes MANTER/REATIVADO/INTEGRAR/CORRIGIR/CONSOLIDAR/CANDIDATO_A_REMOCAO/DEPENDENTE_DE_DECISAO_HUMANA; verificações datadas com evidência `arquivo:linha` |
| Zero remoções | ✅ Confirmado — nenhuma exclusão executada; CANDIDATO_A_REMOCAO é só proposta |
| Handoffs | ✅ 8 handoffs formais em `.agents/handoffs/` para squads donos (72, 60, 59, 96, 11, 76, 78) |
| Commits paralelos t03 | ⚠️ `e41631fdf6` (deeplink `birthhub360://` via ACTIVE_NAV_TABS — correto, fonte única de verdade) + `44305ba668` (idempotência outbox offline, +636 linhas majoritariamente testes) — **não constam no consolidado** |
| Commits paralelos t04 | ⚠️ 4 commits: `@deprecated` em 7 implementações Bitrix paralelas + 4 CNPJ órfãos + `webhookIdempotency`; consolidação `universalMeetingsTool`→`GoogleCalendarService`; gate de nome Receita p/ CNPJ scraping — **não constam no consolidado** |
| Testes | ❌ Não executados (limitação declarada; vitest instável no host) |
| **Colisões cross-onda** | 🔴 **`src/features/prospecting/services/cnpj.util.ts`** está em `onda-035/integracoes-p0` (preservação) **E** modificado em `onda-034/t04` → conflito certo. **3 arquivos mobile** (`offlineSync.idempotency.test.ts`, `sync.test.ts`, `deeplinksHandler.test.ts`) em `onda-035/mobile-pwa` **E** `onda-034/t03` → conflito certo. |

## Itens (M01–M06)

| Item | Veredito | Fundamento |
|---|---|---|
| M01 Sequenciamento/paralelismo | **y** | Condicionado e majoritariamente respeitado, mas sessão paralela commitou em escopo que o consolidado declara excluído (mobile) e fora do relatório — rastreabilidade quebrada. |
| M02 Mobilização integral da squad | **g** | Subagentes + handoffs reais por domínio. |
| M03 Confronto estrutural completo | **g** | Inventário cobre fontes ONDA-011..016/024 com dedup e verificação de estado atual. |
| M04 Auditoria de contratos e conclusão canônica | **y** | Contratos auditados e handoffs emitidos; porém correções reais commitadas em branches próprias (6 commits) sem registro no consolidado e sem testes executados. |
| M05 Restrições de preservação | **g** | Zero remoção; exclusões de ondas paralelas declaradas — **mas violadas na prática** pelos commits t03 mobile (ver colisões). |
| M06 Governança de descontinuação e coordenação | **g** | Handoffs formais + lista de decisões humanas consolidada. |

## Diagnóstico ao Agente 00

- **Onda/Tarefa:** ONDA-034 / M01+M05 · **Arquivos:** `src/features/mobile/**`, `src/features/prospecting/services/cnpj.util.ts` · **SHAs:** `44305ba668`, `e41631fdf6` (t03) · `65d6e531f3`, `0e4a18a4e4`, `ef4841f4ca`, `b5538a3251` (t04)
- **Problema:** (1) trabalho commitado fora do relatório consolidado — consolidado desatualizado; (2) colisão de paths com `onda-035/mobile-pwa` e `onda-035/integracoes-p0`; (3) correções mobile foram declaradas "excluídas" no consolidado mas commitadas na branch paralela.
- **Correção necessária:** reconciliar sessões — atualizar consolidado/registro; definir ordem de merge (sugestão: fixes ONDA-034 antes da preservação ONDA-035 nos paths sobrepostos, ou rebase da preservação); rodar vitest nos arquivos alterados.
- **Teste obrigatório:** `vitest run` dos testes mobile/offlineSync/deeplinks + suites CNPJ/Bitrix tocadas.
- **Critério de aceite:** zero conflito de merge entre onda-034 e onda-035; consolidado reflete todos os commits; testes verdes no SHA final.
- **Dependência:** ONDA-035 (preservação), ONDA-012 (CNPJ), ownership mobile (Squad 80/Navi).
- **Responsável:** Agente 00 (deliberação de ordem) → executor ONDA-034.
