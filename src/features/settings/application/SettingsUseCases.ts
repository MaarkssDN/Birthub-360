/**
 * Settings Application Layer — BirthHub 360
 * UseCases for organization settings and preferences
 */

import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type { ISettingsRepository, OrganizationSettings } from '../domain/SettingsDomain.js';

export class SettingsUseCases {
  constructor(private readonly settingsRepository: ISettingsRepository) {}

  async getSettings(organizationId: string): Promise<OrganizationSettings> {
    if (!organizationId) {
      throw new Error('Identificador da organização é obrigatório');
    }

    const settings = await this.settingsRepository.findByOrganizationId(organizationId);
    if (!settings) {
      throw new Error('Configurações não encontradas para a organização informada');
    }

    return settings;
  }

  async updateSettings(settings: OrganizationSettings): Promise<OrganizationSettings> {
    if (!settings.organizationId) {
      throw new Error('Identificador da organização é obrigatório');
    }
    const companyName = typeof settings.companyName === 'string' ? settings.companyName.trim() : '';
    if (!companyName || companyName.length > 200) {
      throw new AppError('companyName é obrigatório (1–200 caracteres)', 400);
    }

    return this.settingsRepository.saveSettings({ ...settings, companyName });
  }
}
