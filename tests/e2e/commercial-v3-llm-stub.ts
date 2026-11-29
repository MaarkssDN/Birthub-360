/**
 * commercial-v3-llm-stub.ts — garante o stub determinístico do LLM da Comercial V3.1
 * em TODO processo do webServer Playwright, independente da ordem/`if:` dos steps
 * que escrevem `.env.test` no CI.
 *
 * ONDA-018 (flake evaluate-redteam ~50%): o step "Ligar stub determinístico do LLM"
 * do ci.yml não tinha `if:` (default `success()`), então qualquer falha em step
 * anterior o pulava — enquanto "Run E2E Tests" (`if: !cancelled()`) rodava mesmo
 * assim. Sem COMMERCIAL_V3_LLM_STUB, os POSTs /dispatch e /evaluate-redteam caiam
 * no AI Gateway real e estouravam o timeout de 60s do teste.
 *
 * `??=` preserva override explícito (ex.: COMMERCIAL_V3_LLM_STUB=false para
 * depuração local com LLM real); em produção este arquivo nunca é carregado
 * (só o webServer do Playwright importa e2e-server.ts).
 */
process.env.COMMERCIAL_V3_LLM_STUB ??= 'true';
