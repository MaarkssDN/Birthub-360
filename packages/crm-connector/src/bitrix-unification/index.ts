// Unificação Bitrix (sync único) — ponto de entrada da pasta.
// Ligação no barrel do pacote (packages/crm-connector/src/index.ts) e a
// migração dos chamadores são dos donos daqueles arquivos (handoff §18 no
// RELATORIO.md da missão); aqui nada fora da propriedade exclusiva é tocado.
export * from './routes.js';
export * from './unifiedSync.js';
