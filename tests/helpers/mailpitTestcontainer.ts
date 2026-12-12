import { GenericContainer, type StartedTestContainer, Wait } from 'testcontainers';

// Harness de Testcontainers para o Mailpit (Blueprint 45, Onda 0A — Agente 02 Bento).
// Mesma imagem pinada dos serviços de CI (.github/workflows/ci.yml e
// playwright-ci.yml) — ao atualizar a versão, atualizar nos três lugares.
// Digest do manifest multi-arch resolvido via API do Docker Hub
// (2026-12-11); ao atualizar a versão, atualizar versão+digest nos três lugares.
export const MAILPIT_IMAGE = 'axllent/mailpit:v1.34.1@sha256:1c0beb8db617aa61841cfcbb166529a6c246f606059038e3b0bf08d609fbfb3d';
export const MAILPIT_SMTP_PORT = 1025;
export const MAILPIT_API_PORT = 8025;

export interface EphemeralMailpitInstance {
  container: StartedTestContainer;
  smtpHost: string;
  smtpPort: number;
  apiUrl: string;
  stop: () => Promise<void>;
}

export async function startMailpitTestcontainer(
  image: string = MAILPIT_IMAGE,
): Promise<EphemeralMailpitInstance> {
  const container = await new GenericContainer(image)
    .withEnvironment({ MP_MAX_MESSAGES: '500' })
    .withExposedPorts(MAILPIT_SMTP_PORT, MAILPIT_API_PORT)
    .withWaitStrategy(Wait.forHttp('/api/v1/info', MAILPIT_API_PORT))
    .start();

  const host = container.getHost();
  const smtpPort = container.getMappedPort(MAILPIT_SMTP_PORT);
  const apiPort = container.getMappedPort(MAILPIT_API_PORT);

  return {
    container,
    smtpHost: host,
    smtpPort,
    apiUrl: `http://${host}:${apiPort}`,
    stop: async () => {
      await container.stop();
    },
  };
}
