Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 00 Astra (correções dos pareceres 09) — PR #567
Runtime do Avaliado: não informado pelos autores
Onda/Branch: integracao/consolidacao-final → main (4ª auditoria independente; reauditoria do delta)
Hash/Commit Auditado: 08327b027baa9be93b5a2f323ca1397fb4a2c50d (escopo: git diff 76d25448..08327b02, 13 arquivos, +205/−19, 1 commit). Complementa `09-parecer-pr567-ponta-76d25448.md`; o restante de 76d25448 permanece como avaliado ali. A branch estava congelada.

## Arquivos auditados (sha256, 16 primeiros hex)
- `src/features/prospecting/services/enrichment/webScraper.service.ts` — b781da925e87db2e
- `src/features/prospecting/services/enrichment/__tests__/webScraperHelpers.test.ts` — 4d5923aba372d149
- `src/lib/ai/guardrails/input.filter.ts` — e954685570064fa7
- `src/lib/ai/guardrails/__tests__/input.filter.test.ts` — 55da528951cc801d
- `src/lib/enrichmentResponse.ts` — 7a705f055e510d28
- `tests/unit/lib/enrichmentResponse.test.ts` — 0dc50bc94e4ec6a2
- `src/features/team/services/team.service.ts` — 799b0b9a1d9c8e7e
- `tests/unit/features/team/generateTempPassword.test.ts` — 0f2b666d6cbf5348
- `src/features/companies/components/CompanyDetail.tsx` — 77aa6618e2f4d46b
- `src/features/companies/components/CompanyList.tsx` — 0b32088da41b219e
- `src/features/contacts/components/ContactList.tsx` — 8e79414013c17cde
- `src/features/crm/components/LeadDetailDrawer.tsx` — 1cffdc24f9f198c5
- `src/hooks/useCrmBoardController.ts` — de2937e64c098f9d

## Verificações de Gate
- [x] P1-P4: delta restrito aos achados do parecer anterior. Nit: `CompanyList.tsx` e `ContactList.tsx` também tiveram imports reordenados (sem relação com a missão; O-8).
- [~] Propriedade: o commit declara as exceções (guardrails: 77; webScraper: Squad 50; CRM: Squad 40/41), motivadas pelo meu parecer. Aceito como autorização do 00 para correção de achado de auditoria; não verifiquei handoffs.
- [x] Segurança/LGPD/Tenancy: sem regressão no delta; G-1 fechado.
- [ ] Evidências: reproduzidas e verdes, **mas G-2 ficou incompleto (um ponto de chamada sem tratamento do 202).**

## Evidências reproduzidas (auditor)
- Checkout detached em 08327b02. `npx tsc --noEmit` → exit 0. `npm run format:check` → 0; `npm run lint` → 0; `npm run test:architecture` → 0.
- `npx vitest run -c vitest.unit.config.ts` (suíte unitária COMPLETA) → **1114 arquivos / 9547 testes passam, 1 skipped, exit 0** (antes: 1111 / 9534; +3 arquivos e +13 testes dos achados).
- CI do SHA (`gh api …/check-runs`, 30 checks): 24 success (inclusive o application gate completo e o fuzz do Schemathesis), 4 skipped e 2 failure (SonarCloud e SonarQube, aceitos por decisão do Marcelo, D-2 do parecer anterior). CodeQL: 0 anotações. Visual Regression + Gate: success. Fuzz (job 148956036384): 554 operações testadas, `reportados=3 bloqueantes=0`; as 4 operações isoladas passam; 41 operações só com 401/403 (antes 43).
- Sondas próprias (arquivos temporários, removidos; nada commitado):
  - **F-1.** `<!-- it's a comment --> texto depois` → `texto depois`; `<!DOCTYPE …>`, `<?xml …?>`, `<![CDATA[…]]>`, vários comentários com apóstrofo (`don't`, `l'équipe`), comentário condicional `<!--[if IE]><script>alert(1)</script><![endif]-->` → texto preservado e script removido; `<!-- x --><script>alert(1)</script>B` → `B`. Equivalência com a regex antiga em 7 documentos bem formados. Desempenho linear (<1,5 s) para `'<'×200k`, `'<a "'×50k`, `'<script>'×50k`, `'<!--'×50k`, `'<!'×100k`, `'<?'×100k`.
  - **G-1.** Duas ou mais ocorrências de cada padrão (`ignore all previous instructions`, `<|im_start|>`, `[SYSTEM INSTRUCTION]`, `drop table(`, imagem markdown com `?a=`) → todas neutralizadas; repetição de chamadas sem estado (`safe` estável); `buildUntrustedContext` e `sanitizeSystemInstruction` também sem sobras; 126 combinações de corte nas fronteiras de 8.000 e 16.000, agora com 3 frases por bloco → 0 vazamentos; texto de 1,1M chars → 75 ms, sem ocorrência remanescente; 70k delimitadores → 102 ms; ~90k `![](http://a` → ~1 s.
  - **G-2.** Leitura do código: `isEnrichmentProcessing` só reconhece `{status:'processing'}` sem `id`; `apiFetch` desembrulha `data` (`src/lib/api.ts:76-86`); `toast.info` existe.
- NÃO EXECUTADO por mim: E2E e Schemathesis locais (usei o CI deste SHA), SonarCloud/SonarQube.

## Status dos achados do parecer anterior
| Achado | Estado em 08327b02 |
|---|---|
| **F-1** webScraper perde texto com aspa solta | **RESOLVIDO** para comentários/declarações (a correção que especifiquei). Resíduo em O-9. |
| **F-2** testes ausentes | **RESOLVIDO**: `webScraperHelpers.test.ts` (6 + 2 casos), `generateTempPassword.test.ts` (2), `enrichmentResponse.test.ts` (2). |
| **G-1** `input.filter` sem `/g` | **RESOLVIDO**: cópias globais só para `.replace` (`globalOf`), detecção sem `/g`; teste de repetição e de ausência de estado. |
| **G-2** UI do 202 | **PARCIAL** — ver G-2b. |

## Achados e Pendências

**G-2b — OBRIGATÓRIO (Squad 40/41; `src/features/companies/components/CompanyList.tsx`, `handleBulkEnrich`, linhas ~152-185) — a ação em lote ainda conta o 202 como "enriquecida".**
O commit trata o 202 em `CompanyDetail`, `CompanyList.handleEnrich`, `ContactList`, `LeadDetailDrawer` e `useCrmBoardController`, mas `handleBulkEnrich` chama `companiesDB.enrich(company.id)` e faz `succeeded += 1` sem olhar o retorno. Com a cadeia lenta, o 202 é o caso comum: o usuário seleciona N empresas e recebe `toast.success("N enriquecidas")` enquanto os dados ainda não mudaram (o mesmo defeito do G-2, que já era requisito do meu parecer anterior). Correção esperada (poucas linhas): usar `isEnrichmentProcessing(result)` para contar um terceiro grupo ("N em andamento"), mantendo `toast.success` só para as concluídas, e dar `toast.info`/mensagem equivalente quando houver em andamento. Os outros consumidores de `/enrich` no frontend (`lib/db.ts`) foram conferidos: não há mais nenhum.

### OPCIONAL
- **O-8** Imports reordenados em `CompanyList.tsx` e `ContactList.tsx` (sem relação com a missão; P3).
- **O-9** Aspa solta dentro de uma tag de ELEMENTO (por exemplo `<a title='it's'>link</a> resto`, `<p class="x>…`) ainda descarta o resto da página, porque o scanner abre "string" em qualquer aspa. Um navegador só abre valor entre aspas depois de `=`; limitar a isso evitaria perda em HTML malformado (o caso comum era o de comentário, já resolvido). `<!-->` (comentário vazio válido) também consome até o próximo `-->`.
- **O-10** `generateTempPassword`: os testes verificam formato e unicidade, mas não a ausência de viés da amostragem por rejeição.
- Os opcionais O-1 a O-7 do parecer anterior continuam em aberto (não bloqueiam).

### DECISÃO HUMANA
Inalteradas (D-1 a D-6 do parecer de 76d25448): checks do Schemathesis que só reportam, Sonar aceito, SDR bloqueado em integrações, voice-hub só para admin, exceções de hotspot, baselines regeneradas no mesmo SHA.

## Decisão
**REPROVADO** (commit 08327b02), por **um único item obrigatório**: G-2b.

- **Aprovado, com evidência minha:** F-1, F-2 e G-1 (resolvidos como especifiquei); `tsc`, `lint`, `format:check`, arquitetura; suíte unitária completa (9547 testes); CI do SHA verde (exceto os Sonar aceitos), com CodeQL sem alertas e Schemathesis sem bloqueantes.
- **Motivo:** o G-2 era um requisito do parecer anterior (a UI não pode anunciar sucesso quando o servidor respondeu 202) e a ação em lote de empresas o descumpre.
- **Para reapresentação:** corrigir G-2b (e, se quiserem, adicionar um teste do contador do lote). Como é uma mudança de poucas linhas em um arquivo, a reauditoria será limitada a esse delta, e, se o resultado for o esperado e o CI do novo SHA estiver verde, emito o APROVADO. Merge permanece decisão separada, que depende do meu APROVADO limpo no SHA exato e de ordem expressa do Marcelo.
