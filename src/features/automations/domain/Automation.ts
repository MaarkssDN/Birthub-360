import type { AutomationActionLabel, AutomationTriggerLabel } from '../../../lib/enumMap.js';
import type { Repository } from '../../../shared/domain/Repository.js';
import type {
  AutomationVersionChangeReason,
  AutomationVersionSnapshot,
} from './AutomationVersion.js';

export interface Automation {
  id: string;
  name: string;
  enabled: boolean;
  /** Label legível (ex: "Lead criado") — o schema.prisma usa identificadores com @map; ver lib/enumMap.ts. */
  trigger: AutomationTriggerLabel;
  conditions: unknown;
  /** Label legível (ex: "Notificar equipe") — ver lib/enumMap.ts. */
  action: AutomationActionLabel;
  actionConfig: unknown;
  lastRunAt: Date | null;
  runCount: number;
  organizationId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AutomationUpdateOptions {
  /** Guarda otimista: só grava se `updatedAt` atual for exatamente este instante. */
  expectedUpdatedAt?: Date;
  /**
   * Estado completo validado antes da escrita (gate de ativação pós-dry-run).
   * Quando presente, `updateWithVersion` trava a linha tenant-scoped
   * (`SELECT ... FOR UPDATE`) dentro da transação final e só grava se o estado
   * pós-lock ainda for exatamente este — fecha a corrida em que uma edição
   * preserva o mesmo `updatedAt` depois da releitura. O dry-run em si roda
   * fora da transação; o lock cobre só comparar + update + versão.
   */
  expectedState?: AutomationVersionSnapshot;
}

export class AutomationUpdateConflictError extends Error {
  readonly statusCode = 409;

  constructor() {
    super('Automação foi alterada por outra pessoa. Recarregue e tente novamente.');
    this.name = 'AutomationUpdateConflictError';
  }
}

/** Versão histórica que acompanha a mutação da regra na MESMA transação (atomicidade
 *  regra+versão): ou as duas escritas persistem, ou nenhuma. No create o snapshot é o
 *  estado recém-criado (derivado pelo repositório); em update/delete é o estado anterior. */
export interface AutomationVersionMutation {
  snapshot?: AutomationVersionSnapshot;
  editedByUserId: string | null;
  editedByEmail: string | null;
  changeReason: AutomationVersionChangeReason;
}

export interface AutomationRepository extends Repository<Automation> {
  findAllWithFilters(
    organizationId: string,
    query?: string,
    page?: number,
    limit?: number,
  ): Promise<{ data: Automation[]; meta: unknown }>;
  findById(organizationId: string, id: string): Promise<Automation | null>;
  create(organizationId: string, data: Partial<Automation>): Promise<Automation>;
  update(
    organizationId: string,
    id: string,
    data: Partial<Automation>,
    options?: AutomationUpdateOptions,
  ): Promise<Automation>;
  delete(organizationId: string, id: string): Promise<Automation>;
  createWithVersion(
    organizationId: string,
    data: Partial<Automation>,
    version: AutomationVersionMutation,
  ): Promise<Automation>;
  updateWithVersion(
    organizationId: string,
    id: string,
    data: Partial<Automation>,
    options: AutomationUpdateOptions | undefined,
    version: AutomationVersionMutation,
  ): Promise<Automation>;
  deleteWithVersion(
    organizationId: string,
    id: string,
    version: AutomationVersionMutation,
  ): Promise<Automation>;
}
