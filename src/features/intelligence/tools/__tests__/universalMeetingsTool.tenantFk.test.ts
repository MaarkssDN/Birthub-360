import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-AUTORIZACAO-2-20261215 — `universal_meetings_hub` aceitava o `leadId`
 * dos argumentos sem conferir o tenant: `schedule_meeting` gravava Activity
 * (FK simples) e criava evento externo, `synthesize_transcript` gravava Note
 * na timeline de lead de outra organização.
 */
const m = vi.hoisted(() => ({
  leadFindFirst: vi.fn(),
  activityCreate: vi.fn(),
  noteCreate: vi.fn(),
  generateStructuredOutput: vi.fn(),
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    lead: { findFirst: m.leadFindFirst },
    activity: { create: m.activityCreate, findMany: vi.fn() },
    note: { create: m.noteCreate },
    googleWorkspaceConnection: { findFirst: vi.fn().mockResolvedValue(null) },
    publicBookingLink: { findMany: vi.fn().mockResolvedValue([]) },
  },
}));

vi.mock('../../../../lib/context.js', () => ({ getTenantId: () => 'org-a' }));
vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../../../../lib/ai/gateway.js', () => ({
  generateStructuredOutput: m.generateStructuredOutput,
}));
vi.mock('../../../integrations/google/google.service.js', () => ({
  createCalendarEvent: vi.fn(),
}));
vi.mock('../../../../lib/integrations/integrationSettings.repository.js', () => ({
  integrationSettingsRepository: {
    lookup: vi.fn().mockResolvedValue({ state: 'unconfigured' }),
    getStatus: vi.fn(),
  },
}));

import { universalMeetingsTool } from '../universalMeetingsTool.js';

const invoke = async (input: Record<string, unknown>) =>
  JSON.parse(String(await universalMeetingsTool.invoke(input)));

beforeEach(() => {
  vi.clearAllMocks();
  m.activityCreate.mockResolvedValue({ id: 'act-1' });
  m.noteCreate.mockResolvedValue({ id: 'note-1' });
});

describe('universal_meetings_hub — guarda de FK por tenant', () => {
  it('schedule_meeting com lead de outro tenant não grava Activity', async () => {
    m.leadFindFirst.mockResolvedValue(null);
    const result = await invoke({
      action: 'schedule_meeting',
      provider: 'internal',
      leadId: 'lead-de-outro-tenant',
    });
    expect(result.error).toMatch(/Lead vinculado não encontrado/);
    expect(m.activityCreate).not.toHaveBeenCalled();
  });

  it('schedule_meeting com lead do próprio tenant grava Activity', async () => {
    m.leadFindFirst.mockResolvedValue({ id: 'lead-1' });
    const result = await invoke({
      action: 'schedule_meeting',
      provider: 'internal',
      leadId: 'lead-1',
    });
    expect(result.success).toBe(true);
    expect(m.activityCreate).toHaveBeenCalledTimes(1);
  });

  it('synthesize_transcript com lead de outro tenant não chama LLM nem grava Note', async () => {
    m.leadFindFirst.mockResolvedValue(null);
    const result = await invoke({
      action: 'synthesize_transcript',
      leadId: 'lead-de-outro-tenant',
      transcript: 'Transcrição longa o bastante para passar do mínimo exigido.',
    });
    expect(result.error).toMatch(/Lead vinculado não encontrado/);
    expect(m.generateStructuredOutput).not.toHaveBeenCalled();
    expect(m.noteCreate).not.toHaveBeenCalled();
  });
});
