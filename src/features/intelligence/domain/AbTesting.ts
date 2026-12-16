/**
 * Tipos de domínio e Porta (Repository) para Testes A/B de Inteligência Comercial
 */

export interface LogPromptUsageInput {
  organizationId: string;
  leadId: string;
  promptVariant: 'A' | 'B';
  promptName: string;
}

export interface AbTestingRepository {
  recordPromptUsage(input: LogPromptUsageInput): Promise<void>;
  findLeadIdsForVariant(
    organizationId: string,
    variant: 'A' | 'B',
    promptName: string,
  ): Promise<string[]>;
  countConvertedLeads(organizationId: string, leadIds: string[]): Promise<number>;
}
