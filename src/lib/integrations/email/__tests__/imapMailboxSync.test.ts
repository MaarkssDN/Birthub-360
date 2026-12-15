import { describe, expect, it, vi } from 'vitest';
import {
  isImapMailboxSyncEnabled,
  syncOrgMailbox,
  validateOrgMailboxConfig,
  type ImapMailboxProvider,
  type OrgMailboxConfig,
} from '../imapMailboxSync.js';
import type { InboundEmailPayload } from '../inboundAdapter.js';

const CONFIG: OrgMailboxConfig = {
  organizationId: 'org-1',
  mailboxAddress: 'vendas@empresa.example',
  host: 'imap.empresa.example',
  port: 993,
  secure: true,
  username: 'vendas@empresa.example',
  credentialRef: 'secret-ref:imap/org-1',
};

function raw(from: string, subject: string): string {
  return [`From: ${from}`, 'To: vendas@empresa.example', `Subject: ${subject}`, '', 'corpo'].join(
    '\r\n',
  );
}

function provider(messages: { uid: number; raw: string }[], uidValidity = 42): ImapMailboxProvider {
  return { fetchSince: vi.fn(async () => ({ uidValidity, messages })) };
}

describe('imapMailboxSync (F2 sintética)', () => {
  it('flag desligada por padrão: skipped sem tocar o provedor', async () => {
    expect(isImapMailboxSyncEnabled({})).toBe(false);
    expect(isImapMailboxSyncEnabled({ IMAP_MAILBOX_SYNC_ENABLED: 'false' })).toBe(false);
    expect(isImapMailboxSyncEnabled({ IMAP_MAILBOX_SYNC_ENABLED: 'true' })).toBe(true);
    const p = provider([]);
    const outcome = await syncOrgMailbox({
      config: CONFIG,
      provider: p,
      ingest: vi.fn(),
      cursor: null,
      enabled: false,
    });
    expect(outcome).toEqual({ status: 'skipped', reason: 'flag_desligada' });
    expect(p.fetchSince).not.toHaveBeenCalled();
  });

  it('rejeita segredo cru e config inválida sem chamar o provedor', async () => {
    expect(validateOrgMailboxConfig({ ...CONFIG, credentialRef: 'senha123' })).toContain(
      'credentialRef deve ser referência secret-ref:* (nunca segredo cru)',
    );
    const p = provider([]);
    const outcome = await syncOrgMailbox({
      config: { ...CONFIG, port: 0 },
      provider: p,
      ingest: vi.fn(),
      cursor: null,
      enabled: true,
    });
    expect(outcome.status).toBe('invalid_config');
    expect(p.fetchSince).not.toHaveBeenCalled();
  });

  it('ingere em ordem de UID com tenant da config e identidade imap:validity:uid', async () => {
    const ingested: InboundEmailPayload[] = [];
    const outcome = await syncOrgMailbox({
      config: CONFIG,
      provider: provider([
        { uid: 8, raw: raw('lead2@exemplo.example', 'segunda') },
        { uid: 7, raw: raw('lead1@exemplo.example', 'primeira') },
      ]),
      ingest: async (payload) => {
        ingested.push(payload);
      },
      cursor: null,
      enabled: true,
    });
    expect(outcome).toEqual({
      status: 'synced',
      ingested: 2,
      discarded: 0,
      cursor: { uidValidity: 42, lastUid: 8 },
    });
    expect(ingested.map((p) => p.providerMessageId)).toEqual(['imap:42:7', 'imap:42:8']);
    expect(ingested.every((p) => p.organizationId === 'org-1')).toBe(true);
    expect(ingested.every((p) => p.toEmail === 'vendas@empresa.example')).toBe(true);
  });

  it('respeita cursor, descarta sem remetente e recomeça se UIDVALIDITY muda', async () => {
    const ingest = vi.fn(async () => {});
    const outcome = await syncOrgMailbox({
      config: CONFIG,
      provider: provider(
        [
          { uid: 3, raw: raw('a@b.example', 'já vista') },
          { uid: 4, raw: 'Subject: sem from\r\n\r\ncorpo' },
          { uid: 5, raw: raw('c@d.example', 'nova') },
        ],
        99,
      ),
      ingest,
      cursor: { uidValidity: 42, lastUid: 10 },
      enabled: true,
    });
    // UIDVALIDITY 42→99: cursor antigo não vale, UIDs 3..5 são reavaliados.
    expect(outcome).toEqual({
      status: 'synced',
      ingested: 2,
      discarded: 1,
      cursor: { uidValidity: 99, lastUid: 5 },
    });
    expect(ingest).toHaveBeenCalledTimes(2);
  });

  it('falha na ingestão para o cursor na última mensagem com sucesso', async () => {
    let calls = 0;
    const outcome = await syncOrgMailbox({
      config: CONFIG,
      provider: provider([
        { uid: 1, raw: raw('a@b.example', 'ok') },
        { uid: 2, raw: raw('c@d.example', 'falha') },
        { uid: 3, raw: raw('e@f.example', 'não chega') },
      ]),
      ingest: async () => {
        calls += 1;
        if (calls === 2) throw new Error('ingest indisponível');
      },
      cursor: null,
      enabled: true,
    });
    expect(outcome).toEqual({
      status: 'failed',
      ingested: 1,
      discarded: 0,
      cursor: { uidValidity: 42, lastUid: 1 },
      error: 'ingest indisponível',
    });
  });
});
