import type { Express } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { type RedisReply, RedisStore } from 'rate-limit-redis';
import { env } from '../config/env.js';
import { queuesEnabled, rateLimiterConnection } from '../lib/queue/redis.js';
import { type AuthRequest, authenticateToken } from '../shared/middlewares/authenticateToken.js';
import { createExternalCrmTestLimiter } from './externalCrmTestLimiter.js';

const sendRateLimitCommand = (...args: string[]): Promise<RedisReply> =>
  rateLimiterConnection.call(args[0], ...args.slice(1)) as Promise<RedisReply>;

// Sem queuesEnabled (nenhum Redis configurado), a conexão já esgotou as retries e fica
// permanentemente "closed" — usar RedisStore nesse estado faz TODA requisição rejeitar
// com throw em vez de aplicar o limite, derrubando a rota inteira (inclusive health
// checks) com 500. Cai pro store em memória do próprio express-rate-limit, igual ao que
// já acontece fora de produção — limite por processo em vez de compartilhado entre
// instâncias, mas funcional, que é estritamente melhor do que a API inteira fora do ar.
/**
 * Prefixo Redis por limiter. Sem ele, o rate-limit-redis usa o padrão 'rl:'
 * para TODOS os limiters: api/auth/ai/bug/etc. incrementavam o MESMO
 * contador por IP/tenant (ex.: todo o tráfego /api inflava o contador do
 * authLimiter, e uma rota de IA consumia a cota genérica e vice-versa).
 * Em memória cada limiter já tinha store próprio; no Redis, não.
 */
export function rateLimitStorePrefix(limiterName: string): string {
  return `rl:${limiterName}:`;
}

export function redisStoreOrMemory(limiterName: string) {
  return env.NODE_ENV === 'production' && queuesEnabled
    ? new RedisStore({
        sendCommand: sendRateLimitCommand,
        prefix: rateLimitStorePrefix(limiterName),
      })
// Prefixo obrigatório por limiter: sem ele todos compartilham o padrão `rl:` do
// rate-limit-redis e limiters com a mesma chave (organizationId cru no ai/bug/WhatsApp)
// somariam no mesmo contador Redis. Fora de produção/sem filas devolve undefined
// (MemoryStore do express-rate-limit) — fallback declarado, limite por processo.
export function redisStoreOrMemory(prefix: string) {
    ? new RedisStore({ sendCommand: sendRateLimitCommand, prefix })
    : undefined;
}

/**
 * Monta os limitadores de requisição por rota. Precisa rodar antes dos webhooks e do parser
 * JSON global (mesma posição do server.ts original) e depois dos middlewares de segurança de
 * borda (helmet/cors/compression), já que alguns limiters dependem de `req.ip`/trust proxy.
 */
export function applyRateLimiters(app: Express): void {
  // Rate Limiting — API_RATE_LIMIT_MAX req/15min por IP nas rotas /api
  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.API_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    store: redisStoreOrMemory('api'),
    store: redisStoreOrMemory('rl:api:'),
    message: {
      success: false,
      code: 'RATE_LIMITED',
      retryable: true,
      error: 'Too many requests from this IP, please try again after 15 minutes',
    },
  });
  app.use('/api', apiLimiter);

  // Rate Limiting — SEC-008b: 15 req/15min por TENANT (organizationId) nas rotas de IA, não por
  // IP. Por IP, um escritório inteiro atrás do mesmo NAT compartilha (e esgota) a cota de outras
  // organizações; por tenant, cada organização tem a sua própria cota isolada, e vários tenants
  // atrás do mesmo IP não se atrapalham. Exige identidade conhecida ANTES do limiter rodar, por
  // isso authenticateToken foi movido pra cá (e removido do mount tardio destas 3 rotas abaixo —
  // roda só uma vez, não duas).
  const aiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.AI_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    // ipKeyGenerator normaliza/trunca IPv6 corretamente pro fallback (sem isso, express-rate-limit
    // v8 recusa a config na subida: "Custom keyGenerator appears to use request IP without
    // calling the ipKeyGenerator helper... could allow IPv6 users to bypass limits").
    // Prefixo org:/ip: impede colisão entre um organizationId e o IP de
    // fallback no mesmo contador.
    keyGenerator: (req) => {
      const organizationId = (req as AuthRequest).user?.organizationId;
      return organizationId
        ? `org:${organizationId}`
        : `ip:${ipKeyGenerator(req.ip || 'unknown')}`;
    },
    store: redisStoreOrMemory('ai'),
    keyGenerator: (req) =>
      (req as AuthRequest).user?.organizationId || ipKeyGenerator(req.ip || 'unknown'),
    store: redisStoreOrMemory('rl:ai:'),
    message: {
      success: false,
      code: 'RATE_LIMITED',
      retryable: true,
      error:
        'Too many requests to AI services from this organization, please try again after 15 minutes',
    },
  });
  app.use('/api/intelligence', authenticateToken, aiLimiter);
  // As rotas de agentes (Swarm/SDR) também disparam chamadas de LLM e ficavam de
  // fora de qualquer limitador dedicado de IA, cobertas só pelo apiLimiter genérico.
  app.use('/api/agent', authenticateToken, aiLimiter);
  app.use('/api/prospecting/ocr', authenticateToken, aiLimiter);

  // A Base de Conhecimento gera embeddings a cada ingestão e a cada busca, então cai no mesmo
  // limite das rotas de IA — é o mesmo provedor e a mesma cota.
  app.use('/api/knowledge', authenticateToken, aiLimiter);

  // Rate Limiting dedicado e mais restritivo para autenticação — login/cadastro
  // não devem compartilhar a cota genérica de 600 req/15min usada pelo resto da
  // API, que é folgada demais para conter tentativas de força bruta/credential
  // stuffing contra contas específicas.
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.AUTH_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    // get-session e o callback OAuth (GET) são checagens/redirecionamentos disparados
    // automaticamente pelo better-auth a cada carregamento de página — não são o vetor
    // de força bruta que este limiter existe para conter. Só POST (sign-in/sign-up/social)
    // consome a cota.
    skip: (req) => req.method === 'GET',
    store: redisStoreOrMemory('auth'),
    store: redisStoreOrMemory('rl:auth:'),
    message: {
      success: false,
      code: 'RATE_LIMITED',
      retryable: true,
      message: 'Muitas tentativas de autenticação. Tente novamente em 15 minutos.',
    },
  });
  app.use('/api/auth', authLimiter);

  // Rate Limiting dedicado do módulo "Reportar Problema" — por organização (mesmo raciocínio
  // do aiLimiter/SEC-008b), bem mais apertado que o apiLimiter genérico: ninguém legítimo
  // reporta dezenas de bugs em 15 minutos, e cada relato grava uma linha JSONB no banco.
  const bugReportLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.BUG_REPORT_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    // Prefixo org:/ip: impede colisão entre um organizationId e o IP de
    // fallback no mesmo contador.
    keyGenerator: (req) => {
      const organizationId = (req as AuthRequest).user?.organizationId;
      return organizationId
        ? `org:${organizationId}`
        : `ip:${ipKeyGenerator(req.ip || 'unknown')}`;
    },
    store: redisStoreOrMemory('bug-report'),
    keyGenerator: (req) =>
      (req as AuthRequest).user?.organizationId || ipKeyGenerator(req.ip || 'unknown'),
    store: redisStoreOrMemory('rl:bug:'),
    message: {
      success: false,
      code: 'RATE_LIMITED',
      retryable: true,
      error: 'Muitos relatos de problema enviados. Tente novamente em 15 minutos.',
    },
  });
  app.use('/api/bug-reports', authenticateToken, bugReportLimiter);

  // Comandos de voz executam mutações CRM reais (criar lead, mover estágio):
  // cota dedicada por organização+usuário, bem abaixo do apiLimiter genérico.
  const voiceCommandLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const user = (req as AuthRequest).user;
      return user?.organizationId && user?.id
        ? `${user.organizationId}:${user.id}`
        : ipKeyGenerator(req.ip || 'unknown');
    },
    store: redisStoreOrMemory(),
    message: {
      status: 'rate_limited',
      reason: 'Muitos comandos de voz. Tente novamente em 15 minutos.',
    },
  });
  app.use('/api/voice-commands', authenticateToken, voiceCommandLimiter);

  // Rate limiting dedicado da captura pública de lead da landing — por IP, bem mais
  // apertado que o apiLimiter genérico (cada POST pode gravar Company/Contact/Lead +
  // prova de consentimento). Montado sem authenticateToken de propósito: a rota é pública.
  // A chave é req.ip (mesma fonte do hash HMAC na rota). Com TRUST_PROXY=false (default),
  // isso é o IP do socket. Com TRUST_PROXY=true, security.ts reescreve X-Forwarded-For
  // para o valor mais à esquerda antes do Express resolver req.ip — limiter e hash
  // continuam alinhados; o hop confiável em si é follow-up de borda, não desta rota.
  const publicLeadLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.PUBLIC_LEAD_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(req.ip || 'unknown'),
    store: redisStoreOrMemory('public-lead'),
    store: redisStoreOrMemory('rl:lead:'),
    message: {
      ok: false,
      code: 'RATE_LIMITED',
      retryable: true,
      error: 'rate_limited',
    },
  });
  app.use('/api/public/demo-leads', publicLeadLimiter);

  // Captura pública alternativa da landing (/api/public/lead-capture — envio por e-mail,
  // sem persistência). Mesma justificativa de cota apertada: cada POST dispara SMTP real.
  const leadCaptureLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(req.ip || 'unknown'),
    store: redisStoreOrMemory('lead-capture'),
    store: redisStoreOrMemory('rl:lead-capture:'),
    message: {
      success: false,
      code: 'RATE_LIMITED',
      retryable: true,
      error: 'Muitas solicitações enviadas. Tente novamente em 1 hora.',
    },
  });
  app.use('/api/public/lead-capture', leadCaptureLimiter);

  // Canal público de solicitação DSR (LGPD art. 18) — endpoint sem auth que pode
  // disparar e-mails transacionais e, após verificação, exportar/excluir dados
  // do titular. Cota apertada por IP: cada POST gera registro + SMTP real.
  const dsrLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(req.ip || 'unknown'),
    store: redisStoreOrMemory('dsr'),
    store: redisStoreOrMemory('rl:dsr:'),
    message: {
      ok: false,
      code: 'RATE_LIMITED',
      retryable: true,
      error: 'rate_limited',
    },
  });
  app.use('/api/public/data-subject-requests', dsrLimiter);

  // Rate Limiting dedicado de EXPORTAÇÃO (DEM-20261113-002 / MEL-05): gerar
  // CSV/PDF/Excel varre tabelas inteiras do tenant e consome CPU/memória —
  // não pode dividir a cota folgada do apiLimiter. Chave por tenant quando a
  // identidade já está disponível; authenticateToken roda aqui só para popular
  // req.user (idempotente — o router monta o seu próprio depois).
  const exportLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.EXPORT_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    // Prefixo org:/ip: impede colisão entre um organizationId e o IP de
    // fallback no mesmo contador.
    keyGenerator: (req) => {
      const organizationId = (req as AuthRequest).user?.organizationId;
      return organizationId
        ? `org:${organizationId}`
        : `ip:${ipKeyGenerator(req.ip || 'unknown')}`;
    },
    store: redisStoreOrMemory('export'),
    keyGenerator: (req) =>
      (req as AuthRequest).user?.organizationId || ipKeyGenerator(req.ip || 'unknown'),
    store: redisStoreOrMemory('rl:export:'),
    message: {
      success: false,
      code: 'RATE_LIMITED',
      retryable: true,
      error: 'Muitas exportações solicitadas. Tente novamente em 15 minutos.',
    },
  });
  const exportPaths = [
    '/api/analytics/export',
    '/api/analytics/unified-timeline/export',
    '/api/commercial-intelligence/export',
    '/api/leads/export',
  ];
  for (const path of exportPaths) {
    app.use(path, authenticateToken, exportLimiter);
  }

  // Rate Limiting do agendamento público (/book/:slug): endpoint sem auth que
  // grava compromissos — estrito por IP para conter scraping de slots e spam
  // de reservas. authenticateToken NÃO entra aqui (rota é pública).
  const publicBookingLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.PUBLIC_BOOKING_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(req.ip || 'unknown'),
    store: redisStoreOrMemory('public-booking'),
    store: redisStoreOrMemory('rl:booking:'),
    message: {
      success: false,
      code: 'RATE_LIMITED',
      retryable: true,
      error: 'Muitas tentativas de agendamento. Tente novamente em 15 minutos.',
    },
  });
  app.use('/api/calendar/book', publicBookingLimiter);

  // Rate limit dedicado do teste de conexão de CRM externo (POST .../:id/test): cada
  // chamada usa a credencial armazenada do tenant contra o provider. Chave por
  // tenant+usuário (fallback IP), só o POST /test consome a cota — as demais rotas
  // do router passam direto. authenticateToken roda aqui só para popular req.user
  // (idempotente — o mount da rota roda o seu próprio depois); sem sessão, o 401
  // continua vindo antes do limiter, e ADMIN/GESTOR segue no router.
  const externalCrmTestLimiter = createExternalCrmTestLimiter(
    env.EXTERNAL_CRM_TEST_RATE_LIMIT_MAX,
    redisStoreOrMemory(),
  );
  app.use('/api/integrations/external-crm', authenticateToken, externalCrmTestLimiter);
}
