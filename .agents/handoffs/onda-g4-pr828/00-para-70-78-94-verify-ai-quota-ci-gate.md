De: 00 (Astra — Coordenador Global)
Para: 70 (Orion — Coordenador de IA & Enxame), 78 (Oz — FinOps de IA e Orçamento de Tokens), 94 (Tess — CI/CD e Operações Git/Deploy)
Onda: onda-g4-pr828
Status: aberto
Prioridade: bloqueador
Bloqueador-ref: B-08
Sprint destino: Estabilização G4 / CI Main

## Problema
No merge commit `3177f9dcd7ffc611188fa82d6bdc0eae6f49ed90` em `main` (run `49265244196`, workflow `Central Birth Hub 360 Release`), o job `Central Birth Hub 360 / application gate` falhou no step `Verify AI (Hub de IA — geração real)` (`tsx scripts/verify-ai-studio.ts`), derrubando o job agregador `build` (`151596906988`). A causa raiz comprovada nos logs não é regressão de código, mas exaustão simultânea de cotas/créditos gratuitos externos:
- Groq: `HTTP 429` (`TPD: Limit 200000, Used 199889, Requested 754`)
- OpenRouter: `HTTP 402` (`requested up to 117562 tokens, can only afford 3422`)
- Cloudflare Workers AI: `HTTP 429` (`code 4006`, cota diária de 10.000 neurons esgotada)

Como `.github/actions/require-ci-green` exige o check `build` verde (`NO CI PASS = NO DEPLOY`), a indisponibilidade de cota externa bloqueia tanto o gate `build` de PRs quanto os workflows de release (`docker-publish.yml` e `production.yaml`).

## Arquivo(s) envolvido(s)
- `scripts/verify-ai-studio.ts`
- `src/lib/ai/finops/**`
- `.github/workflows/ci.yml`

## Evidência
- GitHub Actions Run `49265244196` / Job `151569796469` (`Central Birth Hub 360 / application gate`) e Job `151596906988` (`build`) sobre `3177f9dcd7ffc611188fa82d6bdc0eae6f49ed90`.

## Alteração necessária
1. Squad 70 (`70 — Orion` e `78 — Oz`): revisar orçamento de tokens (`max_tokens` excessivo solicitado ao OpenRouter: `117562` tokens para um smoke de CI) e estratégia de fallback local/determinístico (ex.: Ollama local no runner ou teto curto de `max_tokens` para o probe de CI) sem mascarar falhas reais de contrato de IA (B-08).
2. Squad 90 (`94 — Tess`): alinhar o step `Verify AI` em `.github/workflows/ci.yml` com o orçamento reduzido de tokens / provedor resiliente de CI para evitar bloqueio espúrio do check `build` por `HTTP 429/402` de tier gratuito externo.

## Teste esperado
- Execução de `npm run verify:ai` (`tsx scripts/verify-ai-studio.ts`) consumindo orçamento mínimo de tokens por probe e passando de forma determinística no job `application gate` do GitHub Actions (`build` verde).

## Contexto adicional
Identificado durante a auditoria pós-merge G4 da PR #828 pelo Agente 09 (Silas) e isolado em handoff próprio para manter o PR de correção do `Dockerfile` (Agente 93) estritamente cirúrgico (P3).
