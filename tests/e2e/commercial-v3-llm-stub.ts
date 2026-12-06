/**
 * commercial-v3-llm-stub.ts â€” garante o stub determinÃ­stico do LLM da Comercial V3.1
 * em TODO processo do webServer Playwright, independente da ordem/`if:` dos steps
 * que escrevem `.env.test` no CI.
 *
 * ONDA-018 (flake evaluate-redteam ~50%): o step "Ligar stub determinÃ­stico do LLM"
 * do ci.yml nÃ£o tinha `if:` (default `success()`), entÃ£o qualquer falha em step
 * anterior o pulava â€” enquanto "Run E2E Tests" (`if: !cancelled()`) rodava mesmo
 * assim. Sem COMMERCIAL_V3_LLM_STUB, os POSTs /dispatch e /evaluate-redteam caiam
 * no AI Gateway real e estouravam o timeout de 60s do teste.
 *
 * `??=` preserva override explÃ­cito (ex.: COMMERCIAL_V3_LLM_STUB=false para
 * depuraÃ§Ã£o local com LLM real); em produÃ§Ã£o este arquivo nunca Ã© carregado
 * (sÃ³ o webServer do Playwright importa e2e-server.ts).
 */
process.env.COMMERCIAL_V3_LLM_STUB ??= 'true';
