import { logger } from './logger.js';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';

let sdkInstance: { start: () => void; shutdown: () => Promise<void> } | null = null;

export function initTracing() {
  if (process.env.OTEL_SDK_DISABLED === 'true') {
    logger.warn('OpenTelemetry desabilitado via OTEL_SDK_DISABLED=true.');
    return;
  }
  try {

    sdkInstance = new NodeSDK({
      traceExporter: new OTLPTraceExporter(),
      // Antes desta mudança, o NodeSDK só registrava traceExporter — NENHUMA métrica saía da
      // aplicação (mesmo as automáticas de runtime/GC do Node), porque sem metricReader não
      // existe MeterProvider nenhum para as instrumentações reportarem. O otel-collector
      // (infrastructure/observability/otel-collector.yml, dono: Agente 10) já recebe OTLP e
      // expõe Prometheus em :9464 — faltava só a aplicação enviar métricas via OTLP também,
      // não só traces. Ver handoff .agents/handoffs/onda-4/10-para-01-metricas-http-otel.md.
      // VALIDADO localmente (Agente 01, Onda 5): com este metricReader, métricas de
      // runtime/GC (nodejs_eventloop_*, v8js_*) chegam de fato em :9464/metrics via
      // @opentelemetry/instrumentation-runtime-node. A métrica HTTP específica que o alerta
      // HighErrorRate5xx (alert.rules.yml) espera (http.server.duration /
      // http_server_duration_milliseconds_*) NÃO apareceu nos testes locais com a versão
      // instalada de @opentelemetry/auto-instrumentations-node (^0.78.0) / instrumentation-http
      // (^0.220.0), mesmo com OTEL_SEMCONV_STABILITY_OPT_IN=http — pendência registrada de
      // volta para o Agente 10 no handoff acima, não resolvida por completo aqui.
      metricReader: new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter() }),
      instrumentations: [getNodeAutoInstrumentations()],
    });

    sdkInstance?.start();
    logger.info('OpenTelemetry initialized');

    process.on('SIGTERM', () => {
      sdkInstance
        ?.shutdown()
        .then(() => logger.info('Tracing terminated'))
        .catch((error) => logger.error({ err: error }, 'Error terminating tracing'))
        .finally(() => process.exit(0));
    });
  } catch (err) {
    // T-01: o catch anterior descartava a exceção — foi assim que um
    // ReferenceError ("require is not defined", ESM, package.json "type":
    // "module") passou por "dependências não instaladas" por meses.
    // A causa é registrada agora; a telemetria continua opcional (boot não falha).
    logger.error({ err }, 'OpenTelemetry init failed');
    logger.warn('OpenTelemetry disabled or dependencies not installed.');
  }
}
