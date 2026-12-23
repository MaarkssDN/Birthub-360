import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('slider temperatura aria-valuetext (Célia 33, id4082)', () => {
  it('AIConfigCenter e PillarToolsForms anunciam valor formatado', () => {
    const ai = read('src/features/dashboard/components/AIConfigCenter.tsx');
    const pillar = read('src/features/settings/components/PillarToolsForms.tsx');
    expect(ai).toContain('aria-valuetext={`Temperatura ${setting.temperature');
    expect(pillar).toContain('aria-valuetext={`Temperatura ${Number(props.aiTemperature)');
  });

  it('AgentOS valor exibido acompanha o slider (estado vivo)', () => {
    const src = read('src/features/voice-hub/pages/Dashboard/AgentOS.tsx');
    expect(src).toContain('const [temperature, setTemperature] = useState(0.3)');
    expect(src).toContain('{temperature.toFixed(1)}');
    expect(src).toContain('value={temperature}');
    expect(src).toContain('onChange={(e) => setTemperature(Number(e.target.value))}');
    expect(src).toContain('aria-valuetext={`Temperatura ${temperature');
    expect(src).not.toContain('defaultValue="0.3"');
  });

  it('Playground label e valor acompanham o slider (estado vivo)', () => {
    const src = read('src/features/voice-hub/pages/Dashboard/Playground.tsx');
    expect(src).toContain('const [temperature, setTemperature] = useState(0.7)');
    expect(src).toContain('Temperatura ({temperature.toFixed(1)})');
    expect(src).toContain('value={temperature}');
    expect(src).toContain('aria-valuetext={`Temperatura ${temperature.toFixed(1)');
  });
});
