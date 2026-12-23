import { describe, expect, it, vi } from 'vitest';
import { SettingsUseCases } from '../../../../src/features/settings/application/SettingsUseCases.js';

function repo() {
  return {
    findByOrganizationId: vi.fn(),
    saveSettings: vi.fn(async (s: any) => s),
  };
}
const base: any = { organizationId: 'org-1', companyName: '  Acme  ' };

describe('SettingsUseCases.updateSettings — validação de contrato', () => {
  it('rejeita companyName vazio/ausente/não-string com 400 sem gravar', async () => {
    for (const companyName of ['', '   ', undefined, 42, { x: 1 }]) {
      const r = repo();
      await expect(new SettingsUseCases(r as any).updateSettings({ ...base, companyName })).rejects.toMatchObject({ statusCode: 400 });
      expect(r.saveSettings).not.toHaveBeenCalled();
    }
  });
  it('grava nome aparado', async () => {
    const r = repo();
    await new SettingsUseCases(r as any).updateSettings(base);
    expect(r.saveSettings).toHaveBeenCalledWith(expect.objectContaining({ companyName: 'Acme' }));
  });
  it('getSettings: sem org 400, org inexistente 404 (não 500)', async () => {
    const r = repo();
    await expect(new SettingsUseCases(r as any).getSettings('')).rejects.toMatchObject({ statusCode: 400 });
    r.findByOrganizationId.mockResolvedValue(null);
    await expect(new SettingsUseCases(r as any).getSettings('org-x')).rejects.toMatchObject({ statusCode: 404 });
  });
  it('getSettings: retorna configurações existentes', async () => {
    const r = repo();
    r.findByOrganizationId.mockResolvedValue(base);
    await expect(new SettingsUseCases(r as any).getSettings('org-1')).resolves.toBe(base);
  });
  it('updateSettings: sem organizationId rejeita 400 sem gravar', async () => {
    const r = repo();
    await expect(new SettingsUseCases(r as any).updateSettings({ ...base, organizationId: '' })).rejects.toMatchObject({ statusCode: 400 });
    expect(r.saveSettings).not.toHaveBeenCalled();
  });
});
