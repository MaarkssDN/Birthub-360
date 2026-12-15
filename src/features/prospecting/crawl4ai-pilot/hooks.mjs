/**
 * Hooks de resolução só para o runner do piloto: troca logger/urlGuard pelos
 * stubs sintéticos e resolve imports `.js` relativos para os `.ts` reais,
 * para o Node executar o WebScraperService de verdade sem instalar deps.
 * Requer Node com type stripping (>= 22.6; medido em Node 24).
 */
export async function resolve(specifier, context, nextResolve) {
  if (specifier.endsWith('/lib/logger.js')) {
    return { url: new URL('./stubs/logger.mjs', import.meta.url).href, shortCircuit: true };
  }
  if (specifier.endsWith('/security/urlGuard.js')) {
    return { url: new URL('./stubs/urlGuard.mjs', import.meta.url).href, shortCircuit: true };
  }
  if (specifier.startsWith('.') && specifier.endsWith('.js')) {
    return nextResolve(specifier.replace(/\.js$/, '.ts'), context);
  }
  return nextResolve(specifier, context);
}
