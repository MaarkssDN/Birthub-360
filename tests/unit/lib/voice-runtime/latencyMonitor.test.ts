import { describe, expect, it } from 'vitest';
import { LatencyMonitor } from '../../../../src/lib/voice-runtime/LatencyMonitor.js';

// HYPERION/MSG-20261215-0737 (Ester 108, lote 43): latência 0 é medição real e
// amostra inválida não pode corromper o total da sessão.
describe('LatencyMonitor', () => {
  it('records 0ms overwriting the previous stale value', () => {
    const monitor = new LatencyMonitor();
    monitor.initialize('s1');
    monitor.recordMetric('s1', 'llmMs', 250);
    monitor.recordMetric('s1', 'llmMs', 0);
    expect(monitor.getMetrics('s1')?.llmMs).toBe(0);
    expect(monitor.getMetrics('s1')?.totalMs).toBe(0);
  });

  it('ignores negative, NaN and Infinity samples', () => {
    const monitor = new LatencyMonitor();
    monitor.initialize('s1');
    monitor.recordMetric('s1', 'llmMs', 100);
    monitor.recordMetric('s1', 'llmMs', -5);
    monitor.recordMetric('s1', 'ttsMs', Number.NaN);
    monitor.recordMetric('s1', 'ttsMs', Number.POSITIVE_INFINITY);
    expect(monitor.getMetrics('s1')?.llmMs).toBe(100);
    expect(monitor.getMetrics('s1')?.ttsMs).toBe(0);
    expect(monitor.getMetrics('s1')?.totalMs).toBe(100);
  });
});
