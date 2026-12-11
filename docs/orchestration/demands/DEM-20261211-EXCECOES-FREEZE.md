# DEM-20261211-EXCECOES-FREEZE — Registro das exceções ao freeze de escopo aprovadas pelo Marcelo

- Status: EM_VALIDAÇÃO (registro documental; aguarda parecer do Agente 09)
- Prioridade: alta
- Responsável principal: Agente 00 (Astra)
- Agentes participantes: 09 (Silas, parecer)
- Dependências: nenhuma
- Bloqueios: nenhum

## 1. Objetivo e escopo
Registrar, de forma rastreável (AGENTS.md §8), que o freeze de escopo (§23) **continua valendo como regra geral** e que existem exceções nomeadas aprovadas pelo Marcelo. Dentro do escopo: documentar as exceções e como elas se relacionam com as demandas do dia. Fora do escopo: alterar código, ampliar as exceções ou autorizar merge de qualquer PR.

## 2. Critérios de aceite e qualidade
### 2.1 Obrigatórios
1. O registro diz que o freeze não foi levantado e lista só as exceções confirmadas.
2. A transcrição literal da confirmação do Marcelo consta na seção 4.
3. O que o Agente 00 não presenciou fica marcado como "relatado, não verificado pelo 00".
4. Parecer do Agente 09 sobre o SHA exato antes de qualquer merge, e merge só com ordem expressa do Marcelo.

### 2.3 Decisões humanas
- Decisão de fundo mencionada no texto relatado ("E a decisão de fundo é sua:") chegou cortada ao 00 e NÃO foi registrada. Pendente de o Marcelo reenviar.

## 3. Exceções registradas
| # | Exceção | Origem (como o 00 soube) | Escopo |
|---|---------|--------------------------|--------|
| E1 | Mapa §11 (11/12): MFA, convite por link, entitlements/billing de plataforma e importação de planilha | Texto relatado ao 00; confirmada pelo Marcelo no chat do 00 | Só os 4 itens nomeados |
| E2 | Blueprint 45 (11/12): programa completo Fase 0 + Ondas 0–3 como exceção controlada ao freeze, **produção NO-GO** | Texto relatado ao 00; confirmada pelo Marcelo no chat do 00. O 00 não leu o documento Blueprint 45 | Fase 0 + Ondas 0–3; sem deploy em produção |

Regra de publicação relatada (12:52): PR em rascunho com CI verde e parecer G4 do Silas, sem perguntar. Merge continua só com ordem expressa do Marcelo (confirmado também pelo texto relatado). O 00 mantém sua regra: parecer APROVADO do 09 sobre o SHA exato + ordem expressa, por PR.

## 4. Orientações e decisões do usuário
- 2026-12-11: "Sim, aprovei essas exceções, pode registrar" (resposta à pergunta do 00 sobre as exceções ao freeze relatadas).
- 2026-12-11: o 00 informou que não registrou aprovações que não passaram pelo seu chat até essa confirmação.

## 5. Relação com PRs e demandas
- PRs citados como nascidos da exceção E2: #765 (Valkey, Onda 0C), #768 (adapter Evolution), #769 (TanStack Table em Contatos). A relação foi declarada no texto relatado; o 00 não auditou esses PRs (sem parecer do 09 por intermédio do 00).
- #754 (segurança, Vito) altera `package.json` e remove `pnpm-lock.yaml`: exige aprovação explícita do 00 (§15). **Não concedida** até haver parecer do 09 e decisão do Marcelo.
- Demandas do dia emitidas pelo 00 (DEM-20261211-001 a 014): 001 (follow-up WhatsApp, PR #746), 002 (teto de custo de IA), 003 (consentimento na prospecção, mergeada via #748), 004 (requireRole, mergeada via #747), 005–014 (autenticação, tenancy, seeds, retenção, RBAC, schema, migrations): sem branch confirmada no momento deste registro; dependem de autorização do Marcelo nos chats dos agentes.
- MFA e convite por link (E1) só podem ser iniciados após autorização individual do Marcelo ao agente (96 Nera) e depois da DEM-20261211-005.

## 6. Resultado final
Registro documental. Freeze continua como regra geral; exceções E1 e E2 confirmadas pelo Marcelo; nenhuma outra ampliação.
