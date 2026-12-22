/**
 * Re-exporta a única fonte de verdade em `./design-system/CommandPalette.js`.
 * Elimina a cópia duplicada detectada na AUDIT-TESTES-20261215 (drift de
 * implementação e de teste idêntico), mesmo padrão de `tokens.ts`/`index.tsx`.
 */
export * from './design-system/CommandPalette.js';
