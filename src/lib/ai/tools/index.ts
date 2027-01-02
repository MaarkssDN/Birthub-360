/**
 * Entrypoint público das ferramentas do Hub de IA (B-08 / C13) — Ada (72).
 * Consumidores (gateway, copiloto, enxame) devem importar daqui, não de
 * caminhos profundos: importar só `registry.js` pula a camada de
 * disponibilidade/validação (`executor.js`) e foi parte da causa de
 * tools anunciadas sem pre-flight.
 */
export {
  adaptStructuredTool,
  type RegisterStructuredToolsOptions,
  registerStructuredTools,
  type StructuredToolLike,
} from './bridge.js';
export {
  type AiToolAvailability,
  type AiToolDefinition,
  type AiToolDescriptor,
  AiToolRegistry,
  aiToolRegistry,
  registerAiTool,
  ToolInputValidationError,
  ToolUnavailableError,
} from './executor.js';
export {
  MAX_RUNTIME_TOOL_TIMEOUT_MS,
  type ToolDefinition,
  type ToolExecutionContext,
  ToolExecutionEngine,
  ToolPermissionError,
  toolEngine,
  toolRegistry,
  ToolTimeoutError,
} from './registry.js';
