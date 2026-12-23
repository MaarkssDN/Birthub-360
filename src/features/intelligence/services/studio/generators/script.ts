import { TerminalSafetyService } from '../../../../../shared/security/terminalSafety.service.js';
import type { StudioGenerationRequest } from '../schema.js';
import { invokeText, SYSTEM_RULES, stripCodeFence } from '../shared.js';
import { normalizeScriptRequest } from './contentBrief.js';

export async function generateScript(
  rawRequest: Extract<StudioGenerationRequest, { kind: 'script' }>,
import { invokeText, type StudioInvokeOptions, SYSTEM_RULES, stripCodeFence } from '../shared.js';
  request: Extract<StudioGenerationRequest, { kind: 'script' }>,
  options?: StudioInvokeOptions,
) {
  const request = normalizeScriptRequest(rawRequest);
  const prompt = `${SYSTEM_RULES}

Gere o artefato solicitado para ${request.brand.name}.
Contexto da marca: ${request.brand.description}
Especificação: ${JSON.stringify(request.inputs, null, 2)}

O resultado deve ser completo, coerente com a linguagem escolhida e seguro por padrão. Para código: inclua
validação, erros úteis, timeouts e variáveis de ambiente; não afirme que integrações foram testadas; não use
credenciais hardcoded. Para prompt de sistema: não solicite cadeia de pensamento privada e defina um contrato
de saída verificável. Retorne SOMENTE o artefato, sem bloco Markdown.`;
  const content = stripCodeFence(
    await invokeText(prompt, 'studio:script', 0.25, 'local-llama3', options),
  );
  const safety = TerminalSafetyService.analyzeCommand(content);
  if (safety.isBlocked) {
    throw new Error(
      `Artefato gerado rejeitado pela política de segurança de terminal: ${safety.reason}`,
    );
  }
  return { content };
}
