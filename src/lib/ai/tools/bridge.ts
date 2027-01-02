/**
 * Ponte catálogo estruturado → registry do Hub de IA (B-08 / C13).
 * Squad 70 — Ada (72).
 *
 * Achado C13: o catálogo real de tools comerciais vive como
 * `DynamicStructuredTool` (LangChain) em
 * `src/features/intelligence/tools/capabilityToolRegistry.ts` e só é
 * consumido pelo enxame; NENHUMA tool é registrada no engine que o
 * gateway do Hub de IA anuncia (`toolRegistry.getAvailableTools`), logo
 * o Hub/Copiloto enxerga zero ferramentas. Esta ponte adapta uma tool
 * estruturada (forma estrutural, sem importar o domínio intelligence —
 * sem ciclo e sem invadir ownership) para `AiToolDefinition`, com
 * `parameters` em JSON Schema derivado do schema zod e `argsSchema`
 * preservado para validação antes da execução.
 *
 * Registrar NÃO autoriza: `allowedTools`/`grantedPermissions` do
 * contexto continuam decidindo exposição e execução (fail-closed).
 * Quem chama decide quais tools expor — tools de escrita (e-mail,
 * mensageria, sync) exigem decisão do dono do catálogo, não default.
 */

import { z } from 'zod';
import { type AiToolDefinition, type AiToolRegistry, aiToolRegistry } from './executor.js';

/** Forma mínima de uma tool estruturada (ex.: DynamicStructuredTool). */
export interface StructuredToolLike {
  name: string;
  description: string;
  /** Schema zod dos argumentos, quando a tool declara um. */
  schema?: z.ZodType;
  invoke: (args: Record<string, unknown>) => Promise<unknown>;
}

export interface RegisterStructuredToolsOptions {
  /** Permissão exigida por nome de tool (ex.: tools de escrita/admin). */
  requiredPermissionByName?: Record<string, string>;
  /** Pre-flight de disponibilidade por nome de tool (B-08). */
  isAvailableByName?: Record<string, AiToolDefinition['isAvailable']>;
}

function parametersFromSchema(schema?: z.ZodType): Record<string, unknown> {
  if (!schema) return { type: 'object', properties: {} };
  try {
    return z.toJSONSchema(schema) as Record<string, unknown>;
  } catch {
    // Schema não conversível não pode virar anúncio enganoso nem quebrar
    // o registro das demais: anuncia objeto aberto e a validação real
    // continua em `argsSchema` antes de executar.
    return { type: 'object', properties: {}, additionalProperties: true };
  }
}

export function adaptStructuredTool(
  tool: StructuredToolLike,
  options: RegisterStructuredToolsOptions = {},
): AiToolDefinition {
  return {
    name: tool.name,
    description: tool.description,
    parameters: parametersFromSchema(tool.schema),
    argsSchema: tool.schema,
    requiredPermission: options.requiredPermissionByName?.[tool.name],
    isAvailable: options.isAvailableByName?.[tool.name],
    execute: (args) => tool.invoke(args),
  };
}

/**
 * Registra um lote de tools estruturadas no registry (default: singleton
 * compartilhado com o gateway). Idempotente por nome: re-registrar
 * substitui a definição, nunca duplica no catálogo anunciado.
 * Retorna os nomes registrados, na ordem de entrada.
 */
export function registerStructuredTools(
  tools: readonly StructuredToolLike[],
  options: RegisterStructuredToolsOptions = {},
  registry: AiToolRegistry = aiToolRegistry,
): string[] {
  const names: string[] = [];
  for (const tool of tools) {
    registry.register(adaptStructuredTool(tool, options));
    names.push(tool.name);
  }
  return names;
}
