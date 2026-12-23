import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { cleanAndParseJson, getAiModel, logAiUsage } from '../../../lib/ai/gateway.js';
import { logger } from '../../../lib/logger.js';

export interface ContactInput {
  name: string;
  role?: string;
  email?: string;
  phone?: string;
  department?: string;
}

export interface ClassifiedDecisionMaker {
  name: string;
  role: string;
  buyingRole:
    | 'Decisor Econômico'
    | 'Decisor Operacional'
    | 'Influenciador Técnico'
    | 'Usuário Final'
    | 'Bloqueador Potencial';
  approachStrategy: string;
  urgencyLevel: 'Alta' | 'Média' | 'Baixa';
}

export interface CommitteeAnalysisResult {
  companyContext?: string;
  members: ClassifiedDecisionMaker[];
  primaryTarget: string;
  recommendations: string[];
}

// FIX-LEADS-54: contato copiado de PDF/planilha/página e eco do modelo
// trazem largura total ou zero-width — nome/e-mail incasáveis iam ao prompt,
// contato só-invisível virava membro fantasma e buyingRole/urgencyLevel em
// variante quebravam o domínio tipado. NFKC dobra fullwidth/NBSP e
// zero-width/BOM/hífen suave são removidos; só-invisível vale como ausente.
function cleanCopyText(value: unknown): string {
  return typeof value === 'string'
    ? value
        .normalize('NFKC')
        .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '';
}

// Texto livre: grafia preservada, só o invisível sai.
function cleanCopyFreeText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '').trim() : '';
}

const BUYING_ROLES = [
  'Decisor Econômico',
  'Decisor Operacional',
  'Influenciador Técnico',
  'Usuário Final',
  'Bloqueador Potencial',
] as const;
const URGENCY_LEVELS = ['Alta', 'Média', 'Baixa'] as const;

function matchDomain<T extends string>(value: unknown, domain: readonly T[], fallback: T): T {
  const cleaned = cleanCopyText(value).toLowerCase();
  return domain.find((entry) => entry.toLowerCase() === cleaned) ?? fallback;
}

function cleanContacts(contacts: ContactInput[]): ContactInput[] {
  const seen = new Set<string>();
  const cleaned: ContactInput[] = [];
  for (const contact of contacts ?? []) {
    const name = cleanCopyText(contact?.name);
    if (!name) continue;
    const role = cleanCopyText(contact.role) || undefined;
    const key = `${name.toLowerCase()}|${(role ?? '').toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push({
      name,
      role,
      email: cleanCopyText(contact.email).toLowerCase() || undefined,
      phone: cleanCopyText(contact.phone) || undefined,
      department: cleanCopyText(contact.department) || undefined,
    });
  }
  return cleaned;
}

function cleanResult(
  parsed: Partial<CommitteeAnalysisResult> | null | undefined,
  companyContext: string | undefined,
): CommitteeAnalysisResult {
  const seen = new Set<string>();
  const members: ClassifiedDecisionMaker[] = [];
  for (const member of parsed?.members ?? []) {
    const name = cleanCopyText(member?.name);
    if (!name) continue;
    const role = cleanCopyText(member.role) || 'Não especificado';
    const key = `${name.toLowerCase()}|${role.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    members.push({
      name,
      role,
      buyingRole: matchDomain(member.buyingRole, BUYING_ROLES, 'Decisor Operacional'),
      approachStrategy:
        cleanCopyFreeText(member.approachStrategy) || 'Validar influência no processo de compras.',
      urgencyLevel: matchDomain(member.urgencyLevel, URGENCY_LEVELS, 'Média'),
    });
  }
  return {
    companyContext,
    members,
    primaryTarget: cleanCopyText(parsed?.primaryTarget) || members[0]?.name || '',
    recommendations: (parsed?.recommendations ?? [])
      .map((entry) => cleanCopyFreeText(entry))
      .filter(Boolean),
  };
}

export class DecisionCommitteeService {
  async mapCommittee(
    contacts: ContactInput[],
    companyContext?: string,
  ): Promise<CommitteeAnalysisResult> {
    const cleanContext = cleanCopyFreeText(companyContext) || undefined;
    contacts = cleanContacts(contacts);
    if (contacts.length === 0) {
      return {
        members: [],
        primaryTarget: '',
        recommendations: ['Nenhum contato fornecido para análise.'],
      };
    }

    const model = getAiModel('local-llama3-fast', 0.2, 'decision-committee');
    const startTime = Date.now();

    const systemPrompt = `Você é um especialista sênior em Vendas B2B Complexas e Engenharia de Contas (Account-Based Marketing).
Analise a lista de contatos de uma empresa alvo e mapeie o Comitê de Decisão de Compra para soluções de Rastreamento, Telemetria e Gestão de Riscos Logísticos (Birth Hub 360 / Birth Hub 360).
Para cada contato, classifique o papel de compra (buyingRole) em:
- "Decisor Econômico" (ex: Diretor Geral, CFO, Dono)
- "Decisor Operacional" (ex: Diretor de Logística, Gerente de Frotas, Gerente de Operações)
- "Influenciador Técnico" (ex: Gerente de TI, Coordenador de Segurança, Engenheiro de Manutenção)
- "Usuário Final" (ex: Operador de Central, Motorista Líder, Monitor de Rota)
- "Bloqueador Potencial" (ex: Compras sem foco em qualidade)

Retorne SEMPRE e APENAS um JSON válido no seguinte formato:
{
  "members": [
    {
      "name": "Nome",
      "role": "Cargo",
      "buyingRole": "Decisor Operacional",
      "approachStrategy": "Como abordar este perfil com foco em dor operacional...",
      "urgencyLevel": "Alta"
    }
  ],
  "primaryTarget": "Nome do contato principal para a 1ª abordagem",
  "recommendations": [
    "Dica prática 1",
    "Dica prática 2"
  ]
}`;

    try {
      const response = await model.invoke([
        new SystemMessage(systemPrompt),
        new HumanMessage(
          `Contexto da Empresa: ${cleanContext || 'Empresa de Transporte e Logística'}\n\nContatos:\n${JSON.stringify(contacts, null, 2)}`,
        ),
      ]);

      await logAiUsage({
        model: response.response_metadata.model,
        usage: response.response_metadata.tokenUsage,
        latencyMs: Date.now() - startTime,
        promptId: 'decision-committee-mapping',
      });

      const parsed = cleanAndParseJson<CommitteeAnalysisResult>(response.content);
      return cleanResult(parsed, cleanContext);
    } catch (error: any) {
      logger.error({ err: error }, 'Erro ao mapear comitê de decisão');
      return {
        companyContext: cleanContext,
        members: contacts.map((c) => ({
          name: c.name,
          role: c.role || 'Não especificado',
          buyingRole: 'Decisor Operacional',
          approachStrategy: 'Validar influência no processo de compras.',
          urgencyLevel: 'Média',
        })),
        primaryTarget: contacts[0]?.name || '',
        recommendations: [
          'Análise de IA temporariamente indisponível. Classificação de contingência aplicada.',
        ],
      };
    }
  }
}
