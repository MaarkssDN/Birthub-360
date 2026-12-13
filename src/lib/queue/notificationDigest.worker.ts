import { Queue, Worker } from 'bullmq';
import { runDigestForUser } from '../../features/notifications/digest/digest.service.js';
import { notificationService } from '../../features/notifications/notification.service.js';
import { sendEmail } from '../email/mailer.js';
import { logger } from '../logger.js';
import { prisma } from '../prisma.js';
import { checkOptOutStatus } from '../../shared/services/optOutCheck.service.js';
import { requestContext } from '../async-context.js';
import { connection, queuesEnabled } from './redis.js';

/**
 * Digest de notificações por e-mail (lote Novu descartado — Agente 66).
 * Varre de hora em hora quem optou por digest diário/semanal no canal e-mail;
 * a idempotência por janela e o horário de silêncio ficam no digest.service.
 * Push fica para a frente do Agente 68 (sem sender ainda — não simular envio).
 */
export const NOTIFICATION_DIGEST_QUEUE_NAME = 'notification-digest';

export const notificationDigestQueue = queuesEnabled
  ? new Queue(NOTIFICATION_DIGEST_QUEUE_NAME, { connection })
  : null;

if (notificationDigestQueue) {
  notificationDigestQueue.on('error', (err) =>
    logger.warn({ message: err.message }, 'notificationDigestQueue offline'),
  );
}

const RUN_EVERY_MS = 60 * 60 * 1000; // 1 hora; janela/idempotência decidem o envio

export async function runNotificationDigestScan(): Promise<number> {
  const delegate = (
    prisma as unknown as {
      notificationPreference?: {
        findMany: (args: unknown) => Promise<
          { organizationId: string; userId: string }[]
        >;
      };
    }
  ).notificationPreference;
  if (!delegate) return 0;
  // R1 Pietro 11: NotificationPreference (e Notification/Setting) estão sob
  // FORCE ROW LEVEL SECURITY — varredura cross-tenant sem contexto devolve 0
  // linhas em silêncio. Padrão do repo (stagnation-scanner/driftScan):
  // descoberta de organizações via bypass (Organization está na allowlist) e
  // todo o resto dentro de requestContext.run({ tenantId }) por organização.
  const organizations = await requestContext.run({ bypassRls: true }, () =>
    prisma.organization.findMany({ select: { id: true } }),
  );
  let enviados = 0;
  for (const { id: organizationId } of organizations) {
    enviados += await requestContext.run({ tenantId: organizationId }, async () => {
      const optedIn = await delegate.findMany({
        where: {
          organizationId,
          channel: 'email',
          enabled: true,
          digest: { in: ['diario', 'semanal'] },
          kind: null,
        },
        select: { organizationId: true, userId: true },
      });
      // Retenção por tenant no mesmo ciclo horário (só lidas > 180 dias).
      await notificationService.pruneReadNotifications(organizationId).catch((err) =>
        logger.warn({ err, organizationId }, 'Expurgo de retenção de notificações falhou'),
      );
      let enviadosOrg = 0;
      for (const { userId } of optedIn) {
        try {
          const result = await runDigestForUser({
            organizationId,
            userId,
            channel: 'email',
            isChannelOptedOut: async () =>
              (await checkOptOutStatus(userId, 'email', organizationId)).blocked,
            sender: async ({ summary }) => {
              const user = await prisma.user.findUnique({
                where: { id: userId },
                select: { email: true },
              });
              if (!user?.email) throw new Error('Usuário sem e-mail para digest.');
              await sendEmail({
                to: user.email,
                subject: `Resumo de notificações — ${summary.total} não lida(s)`,
                text: summary.texto,
              });
            },
          });
          if (result.status === 'enviado') enviadosOrg++;
        } catch (err) {
          logger.warn({ err, organizationId, userId }, 'Digest de notificações falhou para usuário');
        }
      }
      return enviadosOrg;
    });
  }
  return enviados;
}

export function createNotificationDigestWorker(): Worker | null {
  if (!queuesEnabled) return null;
  const worker = new Worker(
    NOTIFICATION_DIGEST_QUEUE_NAME,
    async () => {
      const enviados = await runNotificationDigestScan();
      logger.info({ enviados }, 'Digest de notificações executado.');
    },
    { connection, concurrency: 1 },
  );
  worker.on('failed', (job, err) => {
    logger.error({ err, jobId: job?.id }, 'Digest de notificações falhou');
  });
  return worker;
}

export async function scheduleNotificationDigest(): Promise<void> {
  if (!notificationDigestQueue) return;
  await notificationDigestQueue.upsertJobScheduler(
    'notification-digest-scheduler',
    { every: RUN_EVERY_MS },
    { name: 'notificationDigest', data: {} },
  );
}
