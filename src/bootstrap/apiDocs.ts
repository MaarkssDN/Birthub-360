import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Express } from 'express';
import { parse as parseYaml } from 'yaml';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

/**
 * DOC-002: a API não tinha nenhuma documentação além do código-fonte das rotas. Montada em dev
 * por padrão, ou em qualquer ambiente quando EXPOSE_API_DOCS=true é setado explicitamente —
 * mesmo padrão de opt-in explícito usado por EXPOSE_METRICS/ENABLE_SEARCH (nunca ligado
 * implicitamente em produção). Falha ao carregar o YAML é tratada como não-fatal: loga e segue
 * sem montar /api-docs, em vez de derrubar o boot do servidor inteiro por causa de documentação.
 *
 * Renderer: Scalar (@scalar/api-reference, pin exato no package.json) servido localmente.
 * O middleware oficial do Scalar emite script inline de inicialização, que a CSP de produção
 * (scriptSrc 'self', sem nonce/unsafe-inline) bloquearia — por isso o HTML é próprio, mínimo
 * e sem nenhum script inline: standalone local + init externo, ambos da mesma origem.
 * Sem CDN, sem proxy do Scalar, sem agent/developer tools/fontes externas/telemetria.
 */
const SCALAR_STANDALONE_PATH = path.join(
  process.cwd(),
  'node_modules',
  '@scalar',
  'api-reference',
  'dist',
  'browser',
  'standalone.js',
);

const API_DOCS_HTML = `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Birth Hub 360 — API Reference</title>
  </head>
  <body>
    <div id="app"></div>
    <script src="/api-docs/assets/standalone.js"></script>
    <script src="/api-docs/assets/init.js"></script>
  </body>
</html>
`;

// Arquivo externo (nunca inline) para respeitar a CSP de produção sem afrouxá-la.
// proxyUrl deliberadamente ausente: o try-it fala direto com esta API, nunca via proxy
// de terceiro. persistAuth fica no default (false): credencial não persiste no navegador.
const API_DOCS_INIT_JS = `Scalar.createApiReference('#app', {
  url: '/api-docs/openapi.yaml',
  showDeveloperTools: 'never',
  agent: { disabled: true },
  withDefaultFonts: false,
  telemetry: false,
});
`;

export function mountApiDocs(app: Express): void {
  if (env.NODE_ENV === 'production' && !env.EXPOSE_API_DOCS) return;

  try {
    const openApiYaml = readFileSync(path.join(process.cwd(), 'docs', 'openapi.yaml'), 'utf-8');
    // Parse mantido como validação fail-soft no boot: YAML inválido => sem /api-docs,
    // servidor segue. O renderer lê a spec pela rota bruta abaixo (fonte única).
    parseYaml(openApiYaml);
    if (!existsSync(SCALAR_STANDALONE_PATH)) {
      throw new Error(`Bundle do Scalar não encontrado em ${SCALAR_STANDALONE_PATH}`);
    }
    // Spec bruta, registrada antes da UI — é o que scanners como o ZAP
    // (docker-compose.opensource.yml, security:zap) precisam buscar; a UI serve HTML.
    app.get('/api-docs/openapi.yaml', (_req, res) => {
      res.type('application/yaml').send(openApiYaml);
    });
    app.get('/api-docs/assets/standalone.js', (_req, res) => {
      res.type('application/javascript');
      // Mesma URL muda a cada upgrade do pin: revalidar sempre, nunca cache imutável.
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(SCALAR_STANDALONE_PATH);
    });
    app.get('/api-docs/assets/init.js', (_req, res) => {
      res.type('application/javascript');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(API_DOCS_INIT_JS);
    });
    app.get(['/api-docs', '/api-docs/'], (_req, res) => {
      res.type('text/html');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(API_DOCS_HTML);
    });
  } catch (err: any) {
    logger.warn({ err }, 'Falha ao carregar docs/openapi.yaml — /api-docs não foi montado');
  }
}
