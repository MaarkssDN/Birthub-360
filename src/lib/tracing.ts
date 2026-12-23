// Este módulo exporta métricas via OTLP (collector expõe Prometheus):
// importar a identidade do cleanup registra
// `automation_cleanup_process_info` (prom-client) neste processo desde
// a partida, e o registro OTEL pós-start publica identidade+uptime+inventário no
// meter para o alvo do collector (:9464) enxergar a instância mesmo
// sem inventário (gate no teste de contrato das alert-rules).
// Instrumento OTEL criado antes do MeterProvider global não liga no
// @opentelemetry/api 1.10 (sem proxy): registrar só depois do start.
import {
  automationCleanupOtelViews,
  registerAutomationCleanupOtelMetrics,
} from '../features/automations/automation-cleanup-metrics.js';
import { logger } from './logger.js';

let sdkInstance: { start: () => void; shutdown: () => Promise<void> } | null = null;

export function initTracing() {
  if (process.env.OTEL_SDK_DISABLED === 'true') {
    logger.warn('OpenTelemetry desabilitado via OTEL_SDK_DISABLED=true.');
    return;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { NodeSDK } = require('@opentelemetry/sdk-node');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getNodeAutoInstrumentations } = require('@opentelemetry/auto-instrumentations-node');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { OTLPMetricExporter } = require('@opentelemetry/exporter-metrics-otlp-http');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { AggregationTemporality, PeriodicExportingMetricReader } =
      require('@opentelemetry/sdk-metrics');

    sdkInstance = new NodeSDK({
      traceExporter: new OTLPTraceExporter(),
      // Antes desta mudança, o NodeSDK só registrava traceExporter — NENHUMA métrica saía da
      // aplicação (mesmo as automáticas de runtime/GC do Node), porque sem metricReaders não
      // existe MeterProvider nenhum para as instrumentações reportarem. O otel-collector
      // (infrastructure/observability/otel-collector.yml, dono: Agente 10) já recebe OTLP e
      // expõe Prometheus em :9464 — faltava só a aplicação enviar métricas via OTLP também,
      // não só traces. Ver handoff .agents/handoffs/onda-4/10-para-01-metricas-http-otel.md.
      // VALIDADO localmente (Agente 01, Onda 5): com este reader, métricas de
      // runtime/GC (nodejs_eventloop_*, v8js_*) chegam de fato em :9464/metrics via
      // @opentelemetry/instrumentation-runtime-node. A métrica HTTP específica que o alerta
      // HighErrorRate5xx (alert.rules.yml) espera (http.server.duration /
      // http_server_duration_milliseconds_*) NÃO apareceu nos testes locais com a versão
      // instalada de @opentelemetry/auto-instrumentations-node (^0.78.0) / instrumentation-http
      // (^0.220.0), mesmo com OTEL_SEMCONV_STABILITY_OPT_IN=http — pendência registrada de
      // volta para o Agente 10 no handoff acima, não resolvida por completo aqui.
      // Cumulative explícito, vencendo
      // OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE=delta:
      // delta não libera a vaga de cardinalidade do cleanup (o memo
      // do SDK retém o hash de atributos mesmo sem observação nova,
      // provado em teste) e o collector não tem deltatocumulative —
      // gauge delta tende a cair no exporter Prometheus e as regras
      // por tenant do cleanup cegam no alvo :9464. Quem quiser delta
      // para o resto precisa de reader/provider dedicado (Íon), não
      // desta env sobre o exporter compartilhado. A chave é
      // `metricReaders` (plural): o sdk-node 0.301.2 ignora a chave
      // singular e cai no reader do env — com ela, este pin era
      // config morta e a env delta valia (provado com o pacote
      // instalado: singular -> DELTA, plural pinado -> CUMULATIVE;
      // gate no teste de contrato das alert-rules).
      metricReaders: [
        new PeriodicExportingMetricReader({
          exporter: new OTLPMetricExporter({
            temporalityPreference: AggregationTemporality.CUMULATIVE,
          }),
        }),
      ],
      // Cardinalidade do inventário do cleanup: sem view, o default do
      // SDK (2.000 datapoints/instrumento) colapsa `rows` (9 kinds por
      // tenant) a partir de ~222 tenants num datapoint de overflow sem
      // tenant. A view é escopada ao meter do cleanup e expressa a
      // capacidade em tenants (ver automation-cleanup-metrics.ts).
      views: automationCleanupOtelViews(),
      instrumentations: [getNodeAutoInstrumentations()],
    });

    sdkInstance?.start();
    // Provider global registrado pelo start: agora o meter OTEL liga e
    // identidade+uptime+inventário do cleanup saem pelo OTLP para o collector.
    registerAutomationCleanupOtelMetrics();
    logger.info('OpenTelemetry initialized');

    process.on('SIGTERM', () => {
      sdkInstance
        ?.shutdown()
        .then(() => logger.info('Tracing terminated'))
        .catch((error) => logger.error({ err: error }, 'Error terminating tracing'))
        .finally(() => process.exit(0));
    });
  } catch {
    logger.warn('OpenTelemetry disabled or dependencies not installed.');
  }
}
