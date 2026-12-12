import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { generateEmailDraft } from '../../../lib/ai/features.js';
import { getTenantId } from '../../../lib/async-context.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { assertPiiExternalConsent } from '../services/guardrails.service.js';
import { proposePendingWrite } from './pendingWriteProposal.js';
import { universalTasksAndNotesSchema } from './universalTasksAndNotesTool.js';

const copywriterSchema = z.object({
  leadId: z
    .string()
    .describe('O ID do Lead (obrigatório; a nota no histórico do Lead é proposta para aprovação)'),
  targetRole: z.string().describe('Cargo ou perfil do decisor (ex: CFO, Gerente de Logística)'),
  icpPainPoint: z.string().describe('A principal dor ou gargalo identificado'),
  tone: z
    .enum(['Persuasivo', 'Consultivo', 'Direto', 'Provocativo'])
    .describe('O tom desejado para a copy'),
});

export const copywriterTool = tool(
  async (args) => {
    const organizationId = getTenantId();
    if (!organizationId) return 'Erro: Contexto de organização ausente.';

    try {
      logger.info({ leadId: args.leadId }, 'Gerando template de cold email via IA');

      const lead = await prisma.lead.findFirst({
        where: { id: args.leadId, organizationId },
        include: { company: true, contact: true },
      });
      if (!lead) {
        // `Note` não tem organizationId próprio: sem esta checagem, um leadId de outro tenant
        // receberia a nota. Nada é gerado nem proposto.
        return `Erro: Lead ${args.leadId} não encontrado nesta organização.`;
      }

      let finalCopy: string;
      try {
        await assertPiiExternalConsent(organizationId);
        const contextStr = [
          `Empresa: ${lead?.company?.tradeName || lead?.company?.legalName || 'Prospect B2B'}`,
          lead?.company?.segment && `Segmento: ${lead.company.segment}`,
          `Cargo alvo: ${args.targetRole}`,
          `Dor central: ${args.icpPainPoint}`,
          `Tom exigido: ${args.tone}`,
        ]
          .filter(Boolean)
          .join(' | ');

        finalCopy = await generateEmailDraft(
          contextStr,
          `Agendar conversa executiva de 15 minutos abordando ${args.icpPainPoint} com tom ${args.tone}`,
          [
            { token: '[CONTACT_NAME]', value: lead?.contact?.name },
            { token: '[CONTACT_EMAIL]', value: lead?.contact?.email },
          ],
        );
      } catch {
        const subject = `Ideia para otimizar ${args.icpPainPoint}`;
        const body = `Olá, tudo bem?\n\nSabemos que, como ${args.targetRole}, um dos maiores desafios atuais é lidar com ${args.icpPainPoint}. Na Birth Hub 360, temos ajudado empresas similares a mitigar exatamente isso com tecnologia de ponta.\n\nFaz sentido agendarmos 10 minutos na próxima semana para trocarmos uma ideia sobre como isso impacta sua operação?`;
        finalCopy = `Assunto: ${subject}\n\n${body}`;
      }

      // DEM-20261211-011: a nota entra no histórico do Lead que os vendedores usam — mesma escrita
      // que `universal_tasks_and_notes` `create_note`, que passou a exigir aprovação humana. A
      // ferramenta devolve o rascunho na hora (leitura) e só PROPÕE salvar a nota: a gravação é feita
      // pelo executor (`aiPendingAction.service.ts`, tipo `universal_tasks_and_notes`) após aprovação.
      const proposal = await proposePendingWrite({
        organizationId,
        entity: 'Note',
        action: 'universal_tasks_and_notes',
        riskLevel: 'medium',
        payload: JSON.parse(
          JSON.stringify(
            universalTasksAndNotesSchema.parse({
              action: 'create_note',
              platform: 'internal',
              leadId: lead.id,
              title: '[Gerado por IA] Sugestão de Cold Email',
              description: finalCopy,
            }),
          ),
        ),
      });
      if (!proposal.ok) {
        logger.error(
          { err: proposal.error, leadId: args.leadId },
          'Falha ao registrar a proposta de nota do copywriter',
        );
        return `Draft de email gerado, mas NÃO foi possível registrar a proposta de salvá-lo no histórico do Lead. Conteúdo gerado:\n\n${finalCopy}`;
      }

      return `Draft de email gerado. Salvar no histórico do Lead aguarda aprovação humana (ação pendente ${proposal.pendingActionId}) — nada foi gravado ainda. Conteúdo gerado:\n\n${finalCopy}`;
    } catch (error: any) {
      logger.error({ err: error, leadId: args.leadId }, 'Erro ao gerar copy do lead');
      return 'Erro ao tentar gerar o draft de email.';
    }
  },
  {
    name: 'generate_cold_email_copy',
    description:
      'Gera uma cópia de email de prospecção fria focada na dor do cliente e propõe salvá-la no histórico do Lead (o salvamento exige aprovação humana).',
    schema: copywriterSchema,
  },
);
