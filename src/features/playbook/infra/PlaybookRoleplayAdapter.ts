import type { RoleplayPlaybookPort } from '../../../shared/contracts/roleplayPlaybook.contract.js';
import type { ObjectionMatrixItemRepository } from '../objection-matrix/domain/ObjectionMatrixItem.js';
import { PrismaObjectionMatrixRepository } from '../objection-matrix/infra/PrismaObjectionMatrixRepository.js';
import type { QualificationMatrixItemRepository } from '../qualification-matrix/domain/QualificationMatrixItem.js';
import { PrismaQualificationMatrixRepository } from '../qualification-matrix/infra/PrismaQualificationMatrixRepository.js';
import { curatedObjectionService } from '../services/curatedObjection.service.js';

// Item legado/importado da matriz com artefato de cópia ia cru para o prompt
// do roleplay: rótulo fullwidth/invisível incasável, linha só-invisível
// (`: `, ` ()`, `[Flywheel] : `) consumindo vaga e a mesma linha nas duas
// grafias duplicada — FIX-PLAYBOOKS-38. Rótulo é casado na forma limpa
// (NFKC dobra fullwidth/NBSP, zero-width/BOM/hífen suave removidos); texto
// livre preserva a grafia e perde só o invisível; linha sem conteúdo real
// é descartada e grafia duplicada entra uma vez só.
const INVISIBLE_COPY_CHARS = /[\u200b-\u200d\ufeff\u00ad]/g;

function cleanCopyLabel(value: unknown): string {
  return typeof value === 'string'
    ? value.normalize('NFKC').replace(INVISIBLE_COPY_CHARS, '').trim()
    : '';
}

function cleanCopyFreeText(value: unknown): string {
  return typeof value === 'string' && cleanCopyLabel(value)
    ? value.replace(INVISIBLE_COPY_CHARS, '').trim()
    : '';
}

function dedupeLines(lines: (string | null)[]): string[] {
  return [...new Set(lines.filter((line): line is string => Boolean(line)))];
}

export class PlaybookRoleplayAdapter implements RoleplayPlaybookPort {
  constructor(
    private qualificationRepo: QualificationMatrixItemRepository = new PrismaQualificationMatrixRepository(),
    private objectionRepo: ObjectionMatrixItemRepository = new PrismaObjectionMatrixRepository(),
  ) {}

  async findQualificationCriteria(rawOrganizationId: string): Promise<string[]> {
    const organizationId = cleanCopyLabel(rawOrganizationId);
    if (!organizationId) return [];
    try {
      const res = await this.qualificationRepo.findAllWithFilters(organizationId, undefined, 1, 50);
      return dedupeLines(
        res.data.map((q) => {
          const category = cleanCopyLabel(q.questionCategory);
          const question = cleanCopyFreeText(q.questionText);
          if (!question) return null;
          return category ? `${category}: ${question}` : question;
        }),
      );
    } catch {
      return [];
    }
  }

  async findObjections(rawOrganizationId: string): Promise<string[]> {
    const organizationId = cleanCopyLabel(rawOrganizationId);
    if (!organizationId) return [];
    let repoObjections: string[] = [];
    try {
      const res = await this.objectionRepo.findAllWithFilters(organizationId, undefined, 1, 50);
      repoObjections = dedupeLines(
        res.data.map((o) => {
          const title = cleanCopyLabel(o.objectionTitle);
          const text = cleanCopyFreeText(o.objectionText);
          if (!title && !text) return null;
          return title && text ? `${title} (${text})` : title || text;
        }),
      );
    } catch {
      // Fallback defensivo para quando o banco estiver offline
    }

    // Conhecimento vivo originado do Data Flywheel
    const curated = await curatedObjectionService.listEligibleForRoleplay(organizationId);
    const curatedObjections = dedupeLines(
      curated.map((c) => {
        const category = cleanCopyLabel(c.category);
        const evidence = cleanCopyFreeText(c.anonymizedEvidence);
        if (!evidence) return null;
        return category ? `[Flywheel] ${category}: ${evidence}` : `[Flywheel] ${evidence}`;
      }),
    );

    return [...repoObjections, ...curatedObjections];
  }
}
