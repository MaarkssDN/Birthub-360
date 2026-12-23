/**
 * Fonte única consolidada (FIX-VOICE-HUB-20261215, HYPERION/MSG-20261215-0299).
 * A implementação canônica vive em `./design-system/useReducedMotion.js`; este arquivo era uma cópia
 * paralela (idêntica exceto caminho de import) e divergia silenciosamente.
 * Mantido apenas como re-export para compatibilidade de importadores/testes.
 */
export * from './design-system/useReducedMotion.js';
