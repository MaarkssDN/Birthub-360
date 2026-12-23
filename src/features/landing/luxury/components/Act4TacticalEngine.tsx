import { useReducedMotion } from 'framer-motion';
import { Cpu, Sparkles, Terminal } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SoundFX } from '../../../../lib/soundEffects.js';
import { MagneticButton } from './MagneticButton.js';
import { SpotlightCard } from './SpotlightCard.js';
import { useElementVisible } from './useElementVisible.js';

export function Act4TacticalEngine() {
  const [activeConsole, setActiveConsole] = useState<'copilot' | 'swarm' | 'pipeline'>('copilot');
  const [callSeconds, setCallSeconds] = useState(252); // 04:12
  const reduce = Boolean(useReducedMotion());
  const [sectionRef, sectionVisible] = useElementVisible<HTMLElement>();
  const timerRunning = !reduce && sectionVisible && activeConsole === 'copilot';

  // Cronômetro vivo da chamada simulada; congelado com reduced-motion e
  // pausado fora da viewport, com a aba oculta ou fora da vista copilot (WCAG 2.2.2)
  useEffect(() => {
    if (!timerRunning) return;
  // Cronômetro da chamada simulada: pausa com a aba oculta (sem custo
  // de render em segundo plano) e só roda na vista do copiloto.
    if (activeConsole !== 'copilot') return;
    const timer = setInterval(() => {
      if (!document.hidden) setCallSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [timerRunning]);
  }, [activeConsole]);

  const formatCallTime = (secs: number) => {
    const m = Math.floor(secs / 60)
      .toString()
      .padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const handleConsoleChange = (mode: 'copilot' | 'swarm' | 'pipeline') => {
    SoundFX.play('click');
    setActiveConsole(mode);
  };

  return (
    <section
      ref={sectionRef}
      id="motor"
      className="relative scroll-mt-24 py-24 sm:py-32 bg-[#0D0D0D] border-t border-white/[0.06] overflow-hidden"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Cabeçalho */}
        <div className="max-w-3xl mx-auto text-center space-y-4 mb-16 sm:mb-20">
          <div className="lux-hud-tag text-[#FF2D9B] border-[#FF2D9B]/30 bg-[#FF2D9B]/[0.08]">
            <Cpu className="w-3.5 h-3.5 text-[#FF2D9B]" />A Verdade Operacional
          </div>

          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-[-0.02em] leading-tight text-[#F8F9FF]">
            Não é uma promessa de apresentação. <br />
            <span className="lux-headline-hero">É engenharia de missão crítica em execução.</span>
          </h2>

          <p className="text-base sm:text-lg text-[#9EADC8] leading-relaxed">
            Veja uma demonstração ilustrativa da central de comando. Cada agente opera com dados
            isolados por tenant e auxilia o time de vendas no contexto da negociação.
          </p>
        </div>

        {/* Console de Observabilidade Tática */}
        <div className="rounded-2xl bg-[#14141A] border border-white/[0.1] shadow-[0_20px_60px_rgba(0,0,0,0.8)] overflow-hidden">
          {/* Top Bar do Console (Estilo Terminal Aeroespacial) */}
          <div className="px-6 py-4 bg-[#101015] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-[#EF4444]/80" />
                <span className="w-3 h-3 rounded-full bg-[#FFC107]/80" />
                <span className="w-3 h-3 rounded-full bg-[#22C55E]/80" />
              </div>
              <span className="text-white/20">|</span>
              <span className="font-mono text-xs text-[#F8F9FF] font-semibold flex items-center gap-2">
                <Terminal className="w-3.5 h-3.5 text-[#00D4FF]" />
                CONSOLE EXECUTIVO · BIRTH-HUB-OS v2.0
              </span>
              <span className="px-2 py-1 rounded-md border border-[#FFC107]/30 bg-[#FFC107]/10 font-mono text-[11px] font-bold text-[#FFC107]">
                CENÁRIO ILUSTRATIVO
              </span>
            </div>

            {/* Alternador de Vistas do Console */}
            <div role="group" aria-label="Vistas do console ilustrativo" className="flex items-center gap-2 bg-black/40 p-1 rounded-lg border border-white/[0.06]">
              <MagneticButton
                aria-pressed={activeConsole === 'copilot'}
                onClick={() => handleConsoleChange('copilot')}
                playSound={false}
                className={`px-3 py-1.5 rounded-md font-mono text-xs transition-colors ${
                  activeConsole === 'copilot'
                    ? 'bg-[#00D4FF]/15 text-[#00D4FF] font-bold border border-[#00D4FF]/30'
                    : 'text-[#9EADC8] hover:text-white'
                }`}
              >
                Copiloto em Chamada
              </MagneticButton>
              <MagneticButton
                aria-pressed={activeConsole === 'swarm'}
                onClick={() => handleConsoleChange('swarm')}
                playSound={false}
                className={`px-3 py-1.5 rounded-md font-mono text-xs transition-colors ${
                  activeConsole === 'swarm'
                    ? 'bg-[#FF2D9B]/15 text-[#FF2D9B] font-bold border border-[#FF2D9B]/30'
                    : 'text-[#9EADC8] hover:text-white'
                }`}
              >
                Enxame de Agentes IA
              </MagneticButton>
              <MagneticButton
                aria-pressed={activeConsole === 'pipeline'}
                onClick={() => handleConsoleChange('pipeline')}
                playSound={false}
                className={`px-3 py-1.5 rounded-md font-mono text-xs transition-colors ${
                  activeConsole === 'pipeline'
                    ? 'bg-[#FFC107]/15 text-[#FFC107] font-bold border border-[#FFC107]/30'
                    : 'text-[#9EADC8] hover:text-white'
                }`}
              >
                Telemetria de Negócios
              </MagneticButton>
            </div>
          </div>

          {/* Área Principal do Console */}
          <div className="p-6 sm:p-10">
            {activeConsole === 'copilot' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* Coluna Esquerda: Contexto da Ligação & Decisor */}
                <div className="lg:col-span-5 space-y-6">
                  <div className="p-5 rounded-xl bg-black/40 border border-white/[0.08] space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs text-[#00D4FF] uppercase tracking-wider font-semibold">
                        Sessão de voz ilustrativa #8291
                      </span>
                      <span className="flex items-center gap-1.5 text-xs font-mono text-[#22C55E]">
                        <span aria-hidden="true" className="flex items-center gap-1.5">
                          <span
                            className={`h-2 w-2 rounded-full bg-[#22C55E] ${timerRunning ? 'animate-ping' : ''}`}
                          />
                          {formatCallTime(callSeconds)} simulados
                        </span>
                        <span className="sr-only">Sessão ilustrativa em andamento</span>
                        <span className="h-2 w-2 rounded-full bg-[#22C55E] motion-safe:animate-ping" />
                        {formatCallTime(callSeconds)} simulados
                      </span>
                    </div>

                    <div>
                      <h3 className="text-lg font-bold text-[#F8F9FF]">
                        Diretor de Operações — Logística Global
                      </h3>
                      <p className="text-xs text-[#9EADC8]">
                        Conta Qualificada ICP Tier-1 · Ticket Previsto: R$ 180.000
                      </p>
                    </div>

                    <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between text-xs font-mono">
                      <span className="text-[#9EADC8]">Probabilidade ilustrativa:</span>
                      <span className="text-[#FFC107] font-bold">84% de fechamento</span>
                    </div>
                  </div>

                  <div className="p-5 rounded-xl bg-black/40 border border-white/[0.08] space-y-3">
                    <span className="font-mono text-xs text-[#FF2D9B] uppercase tracking-wider font-semibold">
                      Exemplo de objeção detectada
                    </span>
                    <blockquote className="text-sm text-[#F8F9FF] italic">
                      Precisamos entender como vocês garantem que os dados dos nossos clientes não
                      vão vazar entre contas.
                    </blockquote>
                  </div>
                </div>

                {/* Coluna Direita: Recomendação Tática do Copiloto */}
                <div className="lg:col-span-7 space-y-4">
                  <div className="p-6 rounded-xl bg-[#00D4FF]/[0.03] border border-[#00D4FF]/25 space-y-4">
                    <div className="flex items-center gap-2 text-[#00D4FF]">
                      <Sparkles className="w-5 h-5 text-[#00D4FF]" />
                      <h3 className="font-bold text-base text-[#F8F9FF]">
                        Prescrição do Copiloto (Next Best Action):
                      </h3>
                    </div>

                    <div className="p-4 rounded-lg bg-black/60 border border-[#00D4FF]/20 text-sm text-[#F8F9FF] leading-relaxed space-y-2">
                      <p>
                        <strong>Argumento-Chave:</strong> Destaque o isolamento multi-tenant a nível
                        de banco com RLS (Row Level Security) nativo no PostgreSQL, com acesso
                        isolado por organização.
                      </p>
                      <p className="text-xs text-[#9EADC8] font-mono">
                        Conformidade LGPD por design, auditoria contínua e criptografia AES-256 em
                        repouso.
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-2">
                      <span className="px-3 py-1 rounded-md text-xs font-mono bg-white/[0.05] text-[#F8F9FF] border border-white/[0.1]">
                        Playbook: Matriz de Objeções §4.2
                      </span>
                      <span className="px-3 py-1 rounded-md text-xs font-mono bg-[#22C55E]/10 text-[#22C55E] border border-[#22C55E]/20">
                        Exemplo de playbook validado
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeConsole === 'swarm' && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <SpotlightCard
                  glowColor="rgba(0, 212, 255, 0.2)"
                  className="p-5 bg-black/40 border-[#00D4FF]/20 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs text-[#00D4FF] font-bold">
                      AGENTE 05 · PROSPECÇÃO
                    </span>
                    <span className="h-2 w-2 rounded-full bg-[#00D4FF] motion-safe:animate-pulse" />
                  </div>
                  <p className="text-xs text-[#9EADC8]">
                    Varredura contínua de sinais de expansão, abertura de filiais e contratações em
                    decisores-alvo.
                  </p>
                  <div className="text-xs font-mono text-[#F8F9FF] pt-2 border-t border-white/[0.08]">
                    Status: análise contínua de contas-alvo
                  </div>
                </SpotlightCard>

                <SpotlightCard
                  glowColor="rgba(255, 45, 155, 0.2)"
                  className="p-5 bg-black/40 border-[#FF2D9B]/20 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs text-[#FF2D9B] font-bold">
                      AGENTE 07 · COPILOTO IA
                    </span>
                    <span className="h-2 w-2 rounded-full bg-[#FF2D9B] motion-safe:animate-pulse" />
                  </div>
                  <p className="text-xs text-[#9EADC8]">
                    Geração de diagnósticos de gargalo de pipeline e recomendações de fechamento
                    para closers.
                  </p>
                  <div className="text-xs font-mono text-[#F8F9FF] pt-2 border-t border-white/[0.08]">
                    Status: recomendações contextuais ativas
                  </div>
                </SpotlightCard>

                <SpotlightCard
                  glowColor="rgba(255, 193, 7, 0.2)"
                  className="p-5 bg-black/40 border-[#FFC107]/20 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs text-[#FFC107] font-bold">
                      AGENTE 12 · VOZ &amp; CALLS
                    </span>
                    <span className="h-2 w-2 rounded-full bg-[#FFC107] motion-safe:animate-pulse" />
                  </div>
                  <p className="text-xs text-[#9EADC8]">
                    Transcrição semântica com detecção de sentimento e intenção de compra.
                  </p>
                  <div className="text-xs font-mono text-[#F8F9FF] pt-2 border-t border-white/[0.08]">
                    Status: processamento local e retorno ao pipeline
                  </div>
                </SpotlightCard>
              </div>
            )}

            {activeConsole === 'pipeline' && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div className="p-4 rounded-xl bg-black/40 border border-white/[0.08]">
                    <span className="font-mono text-xs text-[#9EADC8] block">
                      Pipeline ativo (exemplo)
                    </span>
                    <span className="text-xl sm:text-2xl font-bold font-mono text-[#F8F9FF]">
                      R$ 4.280.000
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-black/40 border border-white/[0.08]">
                    <span className="font-mono text-xs text-[#9EADC8] block">
                      Pipeline ponderado (exemplo)
                    </span>
                    <span className="text-xl sm:text-2xl font-bold font-mono text-[#FFC107]">
                      R$ 2.940.000
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-black/40 border border-white/[0.08]">
                    <span className="font-mono text-xs text-[#9EADC8] block">
                      Negócios em risco (exemplo)
                    </span>
                    <span className="text-xl sm:text-2xl font-bold font-mono text-[#EF4444]">
                      3 Contas
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-black/40 border border-white/[0.08]">
                    <span className="font-mono text-xs text-[#9EADC8] block">
                      Meta prevista (exemplo)
                    </span>
                    <span className="text-xl sm:text-2xl font-bold font-mono text-[#22C55E]">
                      114% Atingimento
                    </span>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-black/40 border border-white/[0.08] flex items-center justify-between text-xs font-mono text-[#9EADC8]">
                  <span>
                    Exemplo de painel com atualização periódica e sincronização conforme os
                    conectores ativos.
                  </span>
                  <span className="text-[#00D4FF]">Latência depende da infraestrutura</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
