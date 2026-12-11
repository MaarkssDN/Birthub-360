# DEM-20261210-PARECER09-OPCIONAIS — Opcionais abertos dos pareceres do Agente 09 (#567)

- Status: PLANEJADA
- Prioridade: baixa
- Responsável principal: Agente 00 (Astra), que distribui por dono
- Agentes participantes: 70/77 (Gaia), 22 (Hugo), 21 (Zara), 07 (Íris) conforme o item; 09 (Silas) na revisão
- Dependências: PR #567 mergeado em `main` (`ceca45a4`)
- Bloqueios: nenhum

## 1. Objetivo e escopo

Tratar os itens OPCIONAIS dos pareceres do Agente 09 que não bloquearam o #567 (taxonomia do
`PROTOCOLO_QUALIDADE_E_ACEITE.md` §3: opcional não bloqueia). Cada item vira correção pequena com teste, ou é
descartado com justificativa registrada. Fora de escopo: qualquer item OBRIGATÓRIO (todos resolvidos no #567).

Fonte: `.agents/reviews/09-parecer-pr567-ponta-68c197cd.md` (itens O-1 a O-7 e opcionais adicionais citados nos pareceres `08327b02` e `76d25448`).

## 2. Itens

| Item  | Descrição                                                                                                                                                                                          | Dono sugerido                 |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| O-1   | `renderPromptTemplate` lança `TypeError` para `{{constructor}}`, `{{toString}}`, `{{__proto__}}` (lê `variables[key]` herdado); usar `Object.hasOwn`.                                              | 77 (Gaia) / Squad 70          |
| O-2   | `errorHandler.isPostgresInputDataError` também testa `message.includes('22021'…)`; erro real cuja mensagem contenha esses dígitos viraria 400. Preferir só `meta.code` ou casar `Code: \`22P05\``. | 22 (Hugo)                     |
| O-3   | 43 operações só recebem 401/403 no fuzz (tratado em `DEM-20261210-SCHEMATHESIS-TRIAGEM`).                                                                                                          | 21 (Zara)                     |
| O-4   | `isSocialLink`: `linkedin.com/company` sem barra final não é mais aceito (F-3). Decidir se aceita.                                                                                                 | Squad 50                      |
| O-5   | Referência a commit de baselines `8dbb0a08` inexistente no repositório (o commit presente é `76d254488`). Correção de texto na documentação.                                                       | 00                            |
| O-6   | `LLMGateway`: persona/tom do agente de voz vai na mensagem de usuário, dentro de marcadores "dado, nunca instrução". Sem eval de aderência à persona; rodar 2–3 personas antes de produção.        | 79 (Mina, evals) / 70 (Orion) |
| O-7   | JSDoc órfão em `activityDate.ts`; `pnpm-workspace.yaml` sem handoff (aviso do `verify:ownership`).                                                                                                 | 22 / 00                       |
| Extra | `stripHtmlToText`: aspa solta dentro de tag de **elemento** ainda descarta o resto da página (um navegador só abre string depois de `=`); `<!-->` consome até o próximo `-->`.                     | Squad 50                      |
| Extra | Teste do viés da senha temporária (`generateTempPassword`) e teste do contador do lote em `CompanyList.handleBulkEnrich`.                                                                          | Squad 40 / 96                 |
| Extra | Imports reordenados sem relação em `CompanyList.tsx` e `ContactList.tsx` (ruído do organizador de imports).                                                                                        | 41 (Cadu)                     |

## 3. Critérios de aceite

1. Para cada item: corrigido com teste, ou descartado com justificativa em §4.
2. `npx tsc --noEmit`, `npm run lint`, `npm run format:check`, `npm run test:architecture` e testes da área verdes.
3. Itens que tocam arquivos de outros donos seguem handoff (AGENTS.md §16).
4. Parecer APROVADO do Agente 09 na revisão exata.

## 4. Registro

- 2026-12-10: demanda aberta pelo Agente 00 após o merge do #567.
