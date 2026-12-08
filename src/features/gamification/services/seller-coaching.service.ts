import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { cleanAndParseJson, getAiModel, logAiUsage } from '../../../lib/ai/gateway.js';
import { logger } from '../../../lib/logger.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';

export interface SellerPerformanceData {
  sellerName: string;
  // Sem fonte real no schema atual (não existe outcome de ligação registrado, tipo de atividade
  // "proposta", nem função de vendas em User.role, que é RBAC — ver Piloto 007 em
  // .claude/PILOTS.md). Opcionais em vez de fabricados: nunca preenchidos com um valor inventado.
  role?: 'SDR / Hunter' | 'Closer / Executivo de Contas' | 'Account Manager / Farmer';
  period?: string;
  callsMade: number;
  connectionsRatePercent?: number;
  meetingsScheduled: number;
  proposalsSent?: number;
  dealsClosed: number;
  conversionRatePercent: number;
  avgTicket: number;
  topLossReason?: string;
}

export interface SellerCoachingReport {
  motivationalHeadline: string;
  overallGrade: 'A+' | 'A' | 'B' | 'C' | 'D';
  celebrationPoint: string;
  criticalGaps: string[];
  actionableMicroHabits: string[];
  suggestedTrainingTopic: string;
  nextWeekTargetFocus: string;
}

/**
 * Motor de IA ausente no ambiente: não é bug do servidor. O controller converte em 200 com
 * `unavailable` explícito (sem relatório fabricado) — um 5xx, mesmo documentado, é lido como
 * falha pelo fuzz de contrato e pelos monitores de erro.
 */
export class CoachingUnavailableError extends AppError {
  constructor() {
    super('Coaching por IA indisponível: nenhum motor de IA configurado neste ambiente.', 503);
  }
}

function isAiNotConfigured(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.message.startsWith('Nenhum motor de IA configurado') ||
      (error instanceof AppError && error.statusCode === 503))
  );
}

export class SellerCoachingService {
  async generateCoaching(data: SellerPerformanceData): Promise<SellerCoachingReport> {
    return this.generateCoachingReport(data);
  }

  async generateCoachingReport(data: SellerPerformanceData): Promise<SellerCoachingReport> {
    const startTime = Date.now();

    const systemPrompt = `Você é o Vice-Presidente de Vendas e Mentor de Elite em Vendas Consultivas B2B.
Analise os KPIs de performance do vendedor e gere um relatório de feedback e coaching semanal humanizado, inspirador, pragmático e focado em melhoria de números.
Regras:
1. Comece celebrando um ponto forte real com energia.
2. Seja cirúrgico nos gargalos (ex: se fez muitas ligações mas poucas reuniões, o problema é o gancho inicial/quebra-gelo).
3. Entregue 2 ou 3 micro-hábitos diários fáceis de aplicar na semana seguinte.
4. Se um campo de performance não vier informado no JSON de entrada, não presuma nem invente o valor — ignore-o na análise e não mencione uma métrica que não foi fornecida.

Retorne SEMPRE e APENAS um JSON válido no formato:
{
  "motivationalHeadline": "Semana de alta consistência! Vamos focar na conversão de propostas.",
  "overallGrade": "B",
  "celebrationPoint": "Volume de prospecção acima da meta da equipe (120 ligações).",
  "criticalGaps": [
    "Taxa de conversão de reunião para proposta está em 15% (média do time é 30%)",
    "Motivo de perda recorrente: falta de validação do decisor financeiro"
  ],
  "actionableMicroHabits": [
    "Dedicar os primeiros 5 minutos de cada reunião para validar o orçamento e o processo de decisão",
    "Enviar o resumo de ROI em até 2 horas após a call de demonstração"
  ],
  "suggestedTrainingTopic": "Metodologia Sandler: Qualificação Orçamentária e Comitê de Compra",
  "nextWeekTargetFocus": "Aumentar a taxa de conversão em 10% nas contas acima de 20 veículos."
}`;

    try {
      const model = getAiModel('local-llama3-fast', 0.3, 'seller-coaching');
      const response = await model.invoke([
        new SystemMessage(systemPrompt),
        new HumanMessage(`Dados de Performance do Vendedor:\n${JSON.stringify(data, null, 2)}`),
      ]);

      await logAiUsage({
        model: response.response_metadata.model,
        usage: response.response_metadata.tokenUsage,
        latencyMs: Date.now() - startTime,
        promptId: 'seller-coaching-report',
      });

      return cleanAndParseJson<SellerCoachingReport>(response.content);
    } catch (error: any) {
      // Sem fallback fabricado: um relatório fixo apresentado como análise da
      // IA é pior que um erro honesto. O controller propaga → HTTP 5xx → a UI
      // exibe o estado de erro real.
      logger.error({ err: error }, 'Erro ao gerar coaching do vendedor');
      // Ausência de motor de IA é configuração do ambiente, não bug (ver CoachingUnavailableError);
      // a mensagem não expõe nomes de variáveis de ambiente.
      if (error instanceof CoachingUnavailableError) throw error;
      if (isAiNotConfigured(error)) throw new CoachingUnavailableError();
      if (error instanceof AppError) throw error;
      throw new AppError('Não foi possível gerar o coaching agora. Tente novamente.', 502);
    }
  }
}

export const sellerCoachingService = new SellerCoachingService();
