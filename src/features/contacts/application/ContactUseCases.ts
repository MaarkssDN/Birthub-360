import type { z } from 'zod';
import { logger } from '../../../lib/logger.js';
import { contactSchema } from '../../../lib/zod.js';
import { BaseUseCases } from '../../../shared/application/BaseUseCases.js';
import {
  ENRICHMENT_SYNC_BUDGET_MS,
  raceWithTimeout,
} from '../../../shared/application/raceWithTimeout.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { enrichCompany } from '../../prospecting/services/enrichment.service.js';
import type { Contact, ContactRepository, ContactSort } from '../domain/Contact.js';

export class ContactUseCases extends BaseUseCases<Contact, ContactRepository> {
  constructor(contactRepository: ContactRepository) {
    super(contactRepository);
  }

  async findContacts(
    organizationId: string,
    query?: string,
    page: number = 1,
    limit: number = 50,
    sort?: ContactSort,
  ) {
    return this.repository.findAllWithFilters(organizationId, query, page, limit, sort);
  }

  async findContactById(organizationId: string, id: string) {
    return this.findById(organizationId, id);
  }

  async createContact(organizationId: string, data: z.infer<typeof contactSchema>) {
    const validated = contactSchema.parse(data);
    return this.create(organizationId, validated);
  }

  async updateContact(
    organizationId: string,
    id: string,
    data: Partial<z.infer<typeof contactSchema>>,
  ) {
    return this.update(organizationId, id, data);
  }

  async deleteContact(organizationId: string, id: string) {
    return this.delete(organizationId, id);
  }

  async enrichContact(organizationId: string, id: string) {
    const contact = await this.repository.findById?.(organizationId, id);
    if (!contact) throw new AppError('Contact not found', 404);
    if (!contact.companyId)
      throw new AppError('Contato sem empresa vinculada — não é possível enriquecer', 400);

    const outcome = await raceWithTimeout(
      enrichCompany(organizationId, contact.companyId, {}),
      ENRICHMENT_SYNC_BUDGET_MS,
      (error) => logger.error({ err: error, contactId: id }, 'enrichContact tardio falhou'),
    );
    // Provedores externos lentos: responde 202 (processando) e deixa o enriquecimento terminar.
    if (outcome.timedOut) return { pending: true as const };
    const result = outcome.value;
    const updated = await this.repository.findById?.(organizationId, id);

    return { contact: updated, fit: result.fit, enrichment: result };
  }
}
