import type { FeatureFlagsUseCases } from '../features/feature-flags/application/FeatureFlagsUseCases.js';
import { requestContext } from '../lib/async-context.js';
import { logger } from '../lib/logger.js';
import { container } from '../shared/di/container.js';
import { setupDI } from '../shared/di/setup.js';

/**
 * Inicializa os serviços de aplicação que não são middlewares HTTP: injeção de dependência
 * (repositórios/casos de uso/controllers) e a sincronização do catálogo de feature flags com o
 * banco. Deve rodar depois de todas as rotas montadas e antes do `app.listen(...)`, mesma posição
 * do server.ts original.
 */
export function bootstrapApplicationServices(): void {
  setupDI();

  // Sincroniza o catálogo de feature flags (FEATURE_FLAG_REGISTRY) com a tabela FeatureFlag —
  // idempotente, roda a cada boot. Não bloqueia a subida do servidor por um erro aqui (ex.:
  // banco temporariamente indisponível): loga e segue, mesmo raciocínio dos jobs de
  // agendamento em workers.ts. `bypassRls: true` é necessário aqui: roda antes de qualquer
  // request HTTP existir, sem tenant conhecido — ver FeatureFlag em BYPASS_RLS_ALLOWED_MODELS
  // (src/lib/prisma.ts) para o porquê de ser seguro.
  requestContext.run({ bypassRls: true }, () =>
    container
      .resolve<FeatureFlagsUseCases>('FeatureFlagsUseCases')
      .syncRegistry()
      .catch((err) => {
        // P2021 ("table does not exist") aqui quase sempre significa banco alvo sem a
        // migration 20260815030000_feature_flags_and_bug_reports aplicada — o catálogo de
        // flags fica vazio até `prisma migrate deploy` rodar; o restante do servidor segue
        // normal (flags resolvem fail-closed via isEnabled). Log dedicado para o smoke :3024
        // distinguir "migration pendente" de falha transitória de banco.
        const code = (err as { code?: unknown } | null)?.code;
        if (code === 'P2021') {
          logger.error(
            { err },
            'FeatureFlag table ausente no banco (P2021): migration pendente — rode `prisma migrate deploy` no ambiente alvo',
          );
          return;
        }
        logger.error({ err }, 'Falha ao sincronizar catálogo de feature flags no boot');
      }),
  );
}
