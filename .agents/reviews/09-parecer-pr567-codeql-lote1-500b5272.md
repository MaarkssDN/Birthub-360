Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 77 (Gaia, d924b14c) e 73 (Numa, 007d45e0) — lote 1 CodeQL, PR #567
Runtime do Avaliado: não informado pelos autores
Onda/Branch: integracao/consolidacao-final (merges de agente/77-codeql-guardrails-567 e agente/73-codeql-knowledge-redos-567)
Hash/Commit Auditado: 500b5272 (escopo: git diff 3d34e4cc..500b5272, 11 arquivos)

## Arquivos auditados (sha256, 16 primeiros hex)
- `src/features/cadence/infra/services/cadence-ai.service.ts` — sha256 cdeed9846fee4cd7
- `src/features/knowledge/__tests__/htmlText.test.ts` — sha256 c0fb65b46bc77892
- `src/features/knowledge/htmlText.ts` — sha256 753971a38b66a69e
- `src/features/knowledge/knowledge.routes.ts` — sha256 3e5857d384711382
- `src/features/roleplay/services/roleplay-ai.service.ts` — sha256 1e734609bcf0522b
- `src/lib/ai/guardrails/__tests__/pii.guard.email.test.ts` — sha256 be37f6016957601a
- `src/lib/ai/guardrails/__tests__/prompt-isolation.test.ts` — sha256 4bcdf91358257a5d
- `src/lib/ai/guardrails/index.ts` — sha256 1d010616f739a176
- `src/lib/ai/guardrails/pii.guard.ts` — sha256 20cab54096c607cc
- `src/lib/ai/guardrails/prompt-isolation.ts` — sha256 aba5303c4a85f9f5
- `src/lib/voice-runtime/providers/LLMGateway.ts` — sha256 948e562d1128b293

## Verificações de Gate
- [x] P1-P4: escopo restrito às duas missões; mudanças fora do domínio (cadence-ai, roleplay-ai, LLMGateway) mínimas e justificadas. Sem código morto observado.
- [x] Propriedade: arquivos de Squad 40/60/voice-runtime tocados pontualmente (declarado pelo 77; consentimento do 00 não verificável aqui — INFO).
- [ ] Segurança/LGPD/Tenancy: PII (e-mail) sem regressão; porém ver ACH-01 (regressão funcional) e ACH-02 (eficácia do isolamento).
- [x] Evidências reproduzidas pelo auditor (abaixo).

## Evidências reproduzidas (auditor)
- `npm ci --ignore-scripts` + `npx prisma generate` → OK (node_modules estava ausente no checkout).
- `npm run typecheck` → exit 0 (0 erros).
- `biome lint` nos 11 arquivos → 0 erros, 6 warnings (useTemplate/noImplicitAnyLet; os 2 noImplicitAnyLet em knowledge.routes.ts:229,289 não fazem parte do diff — PRÉ-EXISTENTE).
- `vitest run -c vitest.unit.config.ts` em src/lib/ai, features/knowledge, roleplay, cadence, lib/voice-runtime, lib/voice-hub → 79 arquivos / 791 testes passam.
- Fuzz diferencial (executado e removido; não commitado): findEmailSpans vs regex antiga, 200k entradas aleatórias → 0 divergências; entradas patológicas (50k "a.", "a@"×50k, domínio 100k) ≤ 2 ms. htmlToPlainText vs implementação antiga, 200k HTMLs bem formados → 0 divergências; patológicos (`<!--`×50k, `<script>`×30k, `<`×200k) ≤ 12 ms. Em HTML malformado (< solto/sem fechamento) há divergência esperada/declarada; o novo código também deixa de lançar RangeError em `&#99999999999;` (melhoria).
- NÃO EXECUTADO: integração ai-guardrails-security / ai-safety-adversarial (sem DATABASE_URL); alertas CodeQL (403 também para este auditor em code-scanning/alerts — não foi possível conferir alerta a alerta nem a reanálise de 500b5272).

## Achados e Pendências
**ACH-01 — OBRIGATÓRIO — regressão funcional: truncamento silencioso do histórico do roleplay.**
`buildUntrustedContext` → `fenceUntrustedPromptField` → `inspectIndirectPromptInjection` faz `slice(0, 8000)` (input.filter.ts:27,34). Em roleplay-ai.service.ts, `historico_conversa` (formattedHistory, antes sem limite na HumanMessage) e `transcricao` (avaliação completa) passam a ser cortados nos 8.000 primeiros caracteres: conversas longas perdem os turnos MAIS RECENTES (o início é mantido) e a avaliação final é calculada sobre transcrição incompleta, sem sinalização. Nenhum teste cobre histórico > 8k. Correção esperada (Gaia/Squad 70): fatiar pelo fim (turnos recentes) com marcador explícito ou fence por turno/blocos, + teste de regressão com histórico > 8k.

**ACH-02 — OBRIGATÓRIO (declaração de resolução) — LLMGateway: sanitização ≠ isolamento; alerta provavelmente permanece.**
Em LLMGateway.ts a instrução continua no canal system (Gemini `systemInstruction`, OpenAI `role:'system'`, Anthropic `system`); só passa por `sanitizeSystemInstruction` (remove controle/unicode invisível, substitui frases de override/delimitadores por regex fixa, limita 20k). Isso é higiene, não isolamento: texto de operador/Playground ainda é instrução com autoridade de sistema, e a defesa por regex é contornável (paráfrase, outro idioma). Pior: a supressão `// codeql[js/system-prompt-injection]` foi removida dos 3 sinks e o CodeQL não modela `sanitizeSystemInstruction` como sanitizador; portanto é muito provável que os 3 alertas continuem abertos após a reanálise (não verificável: 403). O lote NÃO pode ser declarado como "alertas de prompt injection resolvidos" no gateway. Opções (decisão do 00/dono): (a) aceitar como risco residual documentado — instrução de agente é configuração confiável de operador — e voltar a dispensar o alerta com justificativa na UI do code scanning; (b) mover o conteúdo variável para a mensagem user. Não classifico (b) como defeito de execução se o 00 escolher (a): é DECISÃO HUMANA, mas o texto do PR não pode afirmar fechamento do alerta sem a reanálise.
Defeito menor associado (OBRIGATÓRIO, baixo): `sanitizeSystemInstruction` processa em blocos de 8.000 sem sobreposição — frase de override/delimitador cortada na fronteira do bloco escapa da substituição; e instruções > 20.000 chars são truncadas sem aviso.

**ACH-03 — INFO/OPCIONAL.** cadence-ai: `channel`/`leadReaction` agora vão só na HumanMessage (fence) e o JSON de saída pede "<o mesmo channel recebido>" — o modelo pode devolver o literal; confirmar que o consumidor valida/sobrescreve `channel` (não verificado). roleplay: persona migrou do system para o turno do usuário (aceitável; evita injeção, mas muda o comportamento de personificação — sem teste de qualidade/eval).

**Confirmado sem achado:** pii.guard (e-mail) — equivalência de semântica e tempo linear comprovados (fuzz acima); redactPII preserva e-mails permitidos; sem regressão LGPD. knowledge/htmlText — equivalência em HTML bem formado, linear, `stripExtension` correto (`a.b.pdf`→`a.b`, `.pdf` mantido, `a.` mantido). Cobertura dos alertas ReDoS: os sinks citados no escopo (EMAIL_PATTERN em pii.guard; 3 regex + `\n\s*\n+` + `/\.[^.]+$/` em knowledge.routes) foram todos substituídos; correspondência alerta↔linha não verificável (403).

## Decisão
**REPROVADO** (commit 500b5272). Motivo: ACH-01 (regressão funcional comprovada por leitura de código — truncamento a 8.000 chars do histórico/transcrição no roleplay) é OBRIGATÓRIO e bloqueia; ACH-02 exige que o 00 decida o tratamento do LLMGateway e que o resultado não seja anunciado como alerta fechado antes da reanálise CodeQL. ReDoS/PII (73 e parte do 77) estão tecnicamente corretos e podem ser mantidos na reapresentação. Qualquer alteração pós 500b5272 exige nova revisão.
