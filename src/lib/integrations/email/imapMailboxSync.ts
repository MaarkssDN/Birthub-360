import { buildInboundEmailPayload, type InboundEmailPayload } from './inboundAdapter.js';
import { parseRawEmail } from './rawEmailParser.js';

/**
 * F2 (P1 Astra 22:46) — menor fatia sintética da caixa IMAP por organização.
 *
 * O que esta fatia É: o núcleo puro/testável do sync — config por org isolada
 * por tenant, credencial somente como REFERÊNCIA (custódia declarada, nenhum
 * segredo em código/log), cursor UIDVALIDITY+UID e o caminho
 * provedor → parser MIME → payload normalizado → porta de ingestão injetada
 * (`ingestInboundEmailReply` no wiring futuro).
 *
 * O que ela NÃO é: nenhum cliente IMAP real, nenhuma conexão, nenhum worker,
 * nenhuma persistência de config/cursor (schema é Pietro/Vera), nenhuma
 * resolução de segredo (custódia é Safira 98). Desligada por padrão:
 * `IMAP_MAILBOX_SYNC_ENABLED` ausente/false ⇒ sync devolve `skipped` sem
 * tocar o provedor. Ligar é decisão de Marcelo.
 */

export interface OrgMailboxConfig {
  organizationId: string;
  /** Caixa/alias da organização (o "para" que identifica o tenant). */
  mailboxAddress: string;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  /**
   * Referência opaca à credencial na custódia (ex.: `secret-ref:imap/org-1`).
   * Nunca a senha em si: valor fora do formato de referência é rejeitado,
   * para segredo cru não entrar em config/log por engano.
   */
  credentialRef: string;
}

export interface MailboxCursor {
  uidValidity: number;
  /** Último UID já ingerido com sucesso (0 = nenhum). */
  lastUid: number;
}

export interface FetchedMailboxMessage {
  uid: number;
  raw: string;
}

/** Porta do transporte. Implementação real (lib IMAP) é fatia futura com §15. */
export interface ImapMailboxProvider {
  fetchSince(
    config: OrgMailboxConfig,
    cursor: MailboxCursor | null,
  ): Promise<{ uidValidity: number; messages: FetchedMailboxMessage[] }>;
}

export type IngestInboundPayload = (payload: InboundEmailPayload) => Promise<void>;

export type MailboxSyncOutcome =
  | { status: 'skipped'; reason: 'flag_desligada' }
  | { status: 'invalid_config'; errors: string[] }
  | {
      status: 'synced';
      ingested: number;
      discarded: number;
      cursor: MailboxCursor;
    }
  | {
      status: 'failed';
      ingested: number;
      discarded: number;
      /** Cursor só avança até a última mensagem ingerida com sucesso. */
      cursor: MailboxCursor | null;
      error: string;
    };

const CREDENTIAL_REF_PATTERN = /^secret-ref:[A-Za-z0-9._\-/]+$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Flag desligada por padrão; só o literal 'true' liga. */
export function isImapMailboxSyncEnabled(env: Record<string, string | undefined>): boolean {
  return env.IMAP_MAILBOX_SYNC_ENABLED === 'true';
}

export function validateOrgMailboxConfig(config: OrgMailboxConfig): string[] {
  const errors: string[] = [];
  if (!config.organizationId?.trim()) errors.push('organizationId ausente');
  if (!EMAIL_PATTERN.test(config.mailboxAddress?.trim() ?? ''))
    errors.push('mailboxAddress inválido');
  if (!config.host?.trim()) errors.push('host ausente');
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535)
    errors.push('port fora da faixa 1-65535');
  if (!config.username?.trim()) errors.push('username ausente');
  if (!CREDENTIAL_REF_PATTERN.test(config.credentialRef?.trim() ?? ''))
    errors.push('credentialRef deve ser referência secret-ref:* (nunca segredo cru)');
  return errors;
}

/**
 * Sincroniza uma caixa de UMA organização. O tenant vem só da config (nunca
 * do conteúdo da mensagem), o providerMessageId é `imap:<uidValidity>:<uid>`
 * (identidade estável do transporte, dedup a jusante) e o cursor só avança
 * após ingestão com sucesso — falha no meio não perde nem pula mensagem.
 * UIDVALIDITY trocado ⇒ recomeça do zero (UIDs antigos não valem mais).
 */
export async function syncOrgMailbox(options: {
  config: OrgMailboxConfig;
  provider: ImapMailboxProvider;
  ingest: IngestInboundPayload;
  cursor: MailboxCursor | null;
  enabled: boolean;
}): Promise<MailboxSyncOutcome> {
  if (!options.enabled) return { status: 'skipped', reason: 'flag_desligada' };

  const errors = validateOrgMailboxConfig(options.config);
  if (errors.length > 0) return { status: 'invalid_config', errors };

  const { config, provider, ingest } = options;
  let cursor = options.cursor;
  let ingested = 0;
  let discarded = 0;

  try {
    const fetched = await provider.fetchSince(config, cursor);
    if (cursor && cursor.uidValidity !== fetched.uidValidity) {
      cursor = { uidValidity: fetched.uidValidity, lastUid: 0 };
    }
    cursor ??= { uidValidity: fetched.uidValidity, lastUid: 0 };

    const ordered = [...fetched.messages].sort((a, b) => a.uid - b.uid);
    for (const message of ordered) {
      if (message.uid <= cursor.lastUid) continue;
      const payload = buildInboundEmailPayload(parseRawEmail(message.raw), {
        organizationId: config.organizationId,
        toEmail: config.mailboxAddress,
        providerMessageId: `imap:${fetched.uidValidity}:${message.uid}`,
      });
      if (payload) {
        await ingest(payload);
        ingested += 1;
      } else {
        discarded += 1;
      }
      cursor = { uidValidity: fetched.uidValidity, lastUid: message.uid };
    }
    return { status: 'synced', ingested, discarded, cursor };
  } catch (error) {
    return {
      status: 'failed',
      ingested,
      discarded,
      cursor,
      error: error instanceof Error ? error.message : 'erro desconhecido no sync IMAP',
    };
  }
}
