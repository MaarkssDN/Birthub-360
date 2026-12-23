// ARCH-009 (auditoria de dívida técnica): este arquivo era um único StudioService.generate() de
// 743 linhas — cada "kind" tinha seu próprio schema Zod, prompt e chamada de modelo, sem
// compartilhar lógica de verdade entre si (por isso a complexidade ciclomática proxy era baixa
// apesar do tamanho: era um if-chain reto, não lógica emaranhada). Decomposto em
// studio/schema.ts (contratos), studio/shared.ts (helpers de invocação de modelo compartilhados)
// e studio/generators/*.ts (um gerador por "kind"). Este arquivo agora só orquestra.

import { generateAssistant } from './studio/generators/assistant.js';
import { generateAutomation } from './studio/generators/automation.js';
import { generateB2bMatrix } from './studio/generators/b2bMatrix.js';
import { generateCallScript } from './studio/generators/callScript.js';
import { generateEmail } from './studio/generators/email.js';
import { generateMessage } from './studio/generators/message.js';
import { generateMethodology } from './studio/generators/methodology.js';
import { generateOcrExtract } from './studio/generators/ocrExtract.js';
import { generateRoleplay, generateRoleplayEvaluation } from './studio/generators/roleplay.js';
import { generateScript } from './studio/generators/script.js';
import { generateSuperagent } from './studio/generators/superagent.js';
import { generateTraining } from './studio/generators/training.js';
import type { StudioGenerationRequest } from './studio/schema.js';
import type { StudioInvokeOptions } from './studio/shared.js';

export {
  assistantRequestSchema,
  type StudioGenerationRequest,
  studioGenerationSchema,
} from './studio/schema.js';

export class StudioService {
  async generate(
    request: StudioGenerationRequest,
    options?: StudioInvokeOptions,
  ): Promise<unknown> {
    switch (request.kind) {
      case 'email':
        return generateEmail(request, options);
      case 'call_script':
        return generateCallScript(request, options);
      case 'message':
        return generateMessage(request, options);
      case 'ocr_extract':
        return generateOcrExtract(request, options);
      case 'b2b_matrix':
        return generateB2bMatrix(request, options);
      case 'training':
        return generateTraining(request, options);
      case 'methodology':
        return generateMethodology(request, options);
      case 'script':
        return generateScript(request, options);
      case 'automation':
        return generateAutomation(request, options);
      case 'assistant':
        return generateAssistant(request, options);
      case 'roleplay':
        return generateRoleplay(request, options);
      case 'roleplay_evaluation':
        return generateRoleplayEvaluation(request, options);
      case 'superagent':
        return generateSuperagent(request, options);
    }
  }
}

export const studioService = new StudioService();
