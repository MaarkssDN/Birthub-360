import { randomUUID } from 'node:crypto';

// Cliente REST mínimo do Mailpit (Blueprint 45, Onda 0A — Agente 02 Bento).
// Só para teste: lê a caixa capturada pela API v1, sem dependência nova.
// Regras: destinatário único por teste, nunca apagar a caixa inteira em suíte
// compartilhada e nunca logar corpo/link/token da mensagem capturada.

export interface MailpitAddress {
  Name?: string;
  Address: string;
}

export interface MailpitAttachment {
  FileName: string;
  ContentType: string;
}

export interface MailpitMessageSummary {
  ID: string;
  From: MailpitAddress;
  To: MailpitAddress[];
  Subject: string;
}

export interface MailpitMessage extends MailpitMessageSummary {
  Text: string;
  HTML: string;
  Attachments: MailpitAttachment[];
}

interface MailpitSearchResponse {
  messages?: MailpitMessageSummary[];
}

const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', 'mailpit']);

export function mailpitBaseUrl(): string {
  const raw = process.env.MAILPIT_URL ?? 'http://127.0.0.1:8025';
  const url = new URL(raw);
  if (!ALLOWED_HOSTS.has(url.hostname)) {
    throw new Error(
      `MAILPIT_URL aponta para host não permitido em teste: ${url.hostname}. ` +
        'Mailpit de teste só pode ser localhost/127.0.0.1/mailpit.',
    );
  }
  return url.origin;
}

export function uniqueRecipient(prefix: string): string {
  return `${prefix}+${randomUUID()}@example.test`;
}

async function mailpitFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`${mailpitBaseUrl()}${path}`, init);
}

export async function waitForMailpit(timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const response = await mailpitFetch('/api/v1/info');
      if (response.ok) return;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(
    `Mailpit não respondeu em ${mailpitBaseUrl()} dentro de ${timeoutMs}ms ` +
      `(${lastError instanceof Error ? lastError.message : 'erro desconhecido'}). ` +
      'Suba o serviço Mailpit (CI) ou defina MAILPIT_URL para uma instância local.',
  );
}

export async function waitForMessageTo(
  recipient: string,
  timeoutMs = 15_000,
): Promise<MailpitMessage> {
  const query = encodeURIComponent(`to:"${recipient}"`);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const response = await mailpitFetch(`/api/v1/search?query=${query}`);
    if (!response.ok) {
      throw new Error(`Busca no Mailpit falhou: HTTP ${response.status}`);
    }
    const data = (await response.json()) as MailpitSearchResponse;
    const summary = data.messages?.[0];
    if (summary) {
      const messageResponse = await mailpitFetch(
        `/api/v1/message/${encodeURIComponent(summary.ID)}`,
      );
      if (!messageResponse.ok) {
        throw new Error(`Leitura da mensagem no Mailpit falhou: HTTP ${messageResponse.status}`);
      }
      return (await messageResponse.json()) as MailpitMessage;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(
    `Nenhuma mensagem para ${recipient} chegou ao Mailpit em ${timeoutMs}ms. ` +
      'Confira se o servidor de teste está com SMTP_HOST/SMTP_PORT apontando para o Mailpit.',
  );
}

export async function deleteMessagesTo(recipient: string): Promise<void> {
  const query = encodeURIComponent(`to:"${recipient}"`);
  const response = await mailpitFetch(`/api/v1/search?query=${query}`, { method: 'DELETE' });
  if (!response.ok) {
    throw new Error(`Limpeza no Mailpit falhou: HTTP ${response.status}`);
  }
}

export function extractFirstUrl(text: string): string {
  const match = text.match(/https?:\/\/[^\s<>"')]+/);
  if (!match) {
    throw new Error('Nenhuma URL encontrada no corpo da mensagem capturada.');
  }
  return match[0];
}
