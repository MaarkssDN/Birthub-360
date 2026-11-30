import type React from 'react';
import { useState } from 'react';
import {
  Play,
  Pause,
  Square,
  AlertCircle,
  List,
  Terminal,
  BarChart2,
  Sparkles,
  Variable,
  Plus,
  Trash2,
  FastForward,
} from 'lucide-react';
import { useStudioStore } from '../../../store/useStudioStore.js';
import { validationEngine } from '../../../../../lib/studio/ValidationEngine.js';
import { motion, AnimatePresence } from 'motion/react';
import { ValidationIssuesList } from './ValidationIssuesList.js';

export function BottomDrawer() {
  const [activeTab, setActiveTab] = useState<
    'runtime' | 'errors' | 'events' | 'analytics' | 'catarina'
  >('runtime');
  const [newVarName, setNewVarName] = useState('');
  const [newVarVal, setNewVarVal] = useState('');
  const [showAddVar, setShowAddVar] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [isAiLoading, setIsAiLoading] = useState(false);

  const {
    nodes,
    edges,
    isDebugging,
    simulationLogs,
    simulationVariables,
    isSimulationPaused,
    simulationSpeedMs,
    startSimulation,
    stopSimulation,
    pauseSimulation,
    resumeSimulation,
    stepSimulationForward,
    updateSimulationVariable,
    deleteSimulationVariable,
    applyAiRefactor,
    generateWorkflowFromPrompt,
  } = useStudioStore();

  const valResult = validationEngine.validate(nodes, edges);
  const { issues } = valResult;

  const handleAddVariable = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newVarName.trim()) return;
    updateSimulationVariable(newVarName.trim(), newVarVal);
    setNewVarName('');
    setNewVarVal('');
    setShowAddVar(false);
  };

  const handleAiRefactor = async (
    mode: 'simplify' | 'reduceCost' | 'reduceLatency' | 'moreHuman',
  ) => {
    setIsAiLoading(true);
    await applyAiRefactor(mode);
    setIsAiLoading(false);
  };

  const handleAiGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim()) return;
    setIsAiLoading(true);
    await generateWorkflowFromPrompt(aiPrompt);
    setAiPrompt('');
    setIsAiLoading(false);
  };

  return (
    <div className="h-72 bg-neon-card/80 backdrop-blur-xl border-t border-line flex flex-col shrink-0 z-20 shadow-[0_-4px_15px_-3px_rgba(0,0,0,0.2)]">
      {/* Tabs Header */}
      <div className="h-10 border-b border-line bg-transparent flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-1 h-full">
          <button
            type="button"
            onClick={() => setActiveTab('runtime')}
            className={`px-3 h-full flex items-center gap-1.5 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'runtime'
                ? 'border-iris/30 text-iris'
                : 'border-transparent text-ink-2 hover:text-ink'
            }`}
          >
            <Play className="w-3.5 h-3.5" /> Runtime Simulator
            {isDebugging && (
              <span className="w-2 h-2 rounded-full bg-critical animate-pulse shadow-[0_0_10px_rgba(239,68,68,0.5)]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('errors')}
            className={`px-3 h-full flex items-center gap-1.5 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'errors'
                ? 'border-iris/30 text-iris'
                : 'border-transparent text-ink-2 hover:text-ink'
            }`}
          >
            <AlertCircle className="w-3.5 h-3.5 text-critical-active" /> Errors & Validation
            {issues.length > 0 && (
              <span className="bg-critical/10 text-critical-active text-[10px] font-bold px-1.5 py-0.5 rounded-full border border-critical/30">
                {issues.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('events')}
            className={`px-3 h-full flex items-center gap-1.5 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'events'
                ? 'border-iris/30 text-iris'
                : 'border-transparent text-ink-2 hover:text-ink'
            }`}
          >
            <List className="w-3.5 h-3.5 text-brand-ink dark:text-brand" /> Event Bus Log
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('analytics')}
            className={`px-3 h-full flex items-center gap-1.5 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'analytics'
                ? 'border-iris/30 text-iris'
                : 'border-transparent text-ink-2 hover:text-ink'
            }`}
          >
            <BarChart2 className="w-3.5 h-3.5 text-ok-active" /> Live Analytics
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('catarina')}
            className={`px-3 h-full flex items-center gap-1.5 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'catarina'
                ? 'border-iris/30 text-iris'
                : 'border-transparent text-ink-2 hover:text-ink'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-iris-active" /> Catarina AI Studio
          </button>
        </div>

        {/* Diagnostic Quick Tag */}
        <div className="flex items-center gap-2">
          <div className="text-[10px] font-bold text-ink-2 font-mono">ENGINE: INDISPONÍVEL</div>
          <div className="h-3 w-px bg-surface" />
          {issues.filter((i) => i.type === 'error').length === 0 ? (
            <div className="text-[10px] font-semibold text-ok-active bg-ok/10 px-1.5 py-0.5 rounded border border-ok/30 shadow-[0_0_5px_rgba(34,197,94,0.2)]">
              COMPILER OK
            </div>
          ) : (
            <div className="text-[10px] font-semibold text-critical-active bg-critical/10 px-1.5 py-0.5 rounded border border-critical/30 shadow-[0_0_5px_rgba(239,68,68,0.2)]">
              COMPILER ERROR ({issues.filter((i) => i.type === 'error').length})
            </div>
          )}
        </div>
      </div>

      {/* Tabs Content */}
      <div className="flex-1 min-h-0 bg-transparent flex overflow-hidden">
        <AnimatePresence mode="wait">
          {activeTab === 'runtime' && (
            <motion.div
              key="runtime"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex-1 flex min-h-0"
            >
              {/* Simulator Controls & Variables */}
              <div className="w-80 border-r border-line p-4 flex flex-col min-h-0 bg-obsidian">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-bold text-ink uppercase tracking-wider">
                    Debugger Playback
                  </span>
                  <span className="text-[10px] font-mono text-ink-2">
                    Speed: {simulationSpeedMs}ms
                  </span>
                </div>

                {/* Interactive Controls Buttons */}
                <div className="flex items-center gap-2 mb-4">
                  {!isDebugging ? (
                    <button
                      type="button"
                      onClick={startSimulation}
                      className="flex-1 py-2 px-3 bg-iris hover:bg-iris text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 shadow-[0_0_15px_rgba(99,102,241,0.3)] border border-iris/30 transition-all"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" /> Play Flow
                    </button>
                  ) : (
                    <>
                      {isSimulationPaused ? (
                        <button
                          type="button"
                          onClick={resumeSimulation}
                          className="flex-1 py-2 px-3 bg-ok-solid hover:bg-ok-solid text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 shadow-[0_0_15px_rgba(16,185,129,0.3)] border border-ok/30 transition-all"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" /> Resume
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={pauseSimulation}
                          className="flex-1 py-2 px-3 bg-warning-solid hover:bg-warning-solid text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 shadow-[0_0_15px_rgba(245,158,11,0.3)] border border-warning/30 transition-all"
                        >
                          <Pause className="w-3.5 h-3.5" /> Pause
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={stepSimulationForward}
                        title="Step Forward (Next Node)"
                        className="p-2 bg-surface hover:bg-surface text-ink rounded-lg text-xs font-semibold transition-all border border-line"
                      >
                        <FastForward className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={stopSimulation}
                        className="py-2 px-3 bg-btn-danger hover:bg-btn-danger-hover text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 shadow-[0_0_15px_rgba(239,68,68,0.3)] border border-critical/30 transition-all"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" /> Stop
                      </button>
                    </>
                  )}
                </div>

                {/* Session Variables Head */}
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-ink flex items-center gap-1">
                    <Variable className="w-3.5 h-3.5 text-iris" /> Telemetry Variables
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAddVar(!showAddVar)}
                    className="text-[10px] font-bold text-iris hover:bg-iris/20 px-1.5 py-0.5 rounded flex items-center gap-0.5 transition-colors border border-transparent hover:border-iris/30"
                  >
                    <Plus className="w-3 h-3" /> Add
                  </button>
                </div>

                {/* Variable Form */}
                {showAddVar && (
                  <form
                    onSubmit={handleAddVariable}
                    className="p-2 bg-surface border border-line rounded-lg mb-2 space-y-2"
                  >
                    <div className="flex gap-1">
                      <input
                        type="text"
                        placeholder="key"
                        aria-label="Nome da variável de telemetria"
                        value={newVarName}
                        onChange={(e) => setNewVarName(e.target.value)}
                        className="w-1/2 text-xs p-1 bg-obsidian border border-line rounded outline-none focus:bg-surface focus:border-iris/30 text-ink placeholder-ink-2"
                        required
                      />
                      <input
                        type="text"
                        placeholder="value"
                        aria-label="Valor da variável de telemetria"
                        value={newVarVal}
                        onChange={(e) => setNewVarVal(e.target.value)}
                        className="w-1/2 text-xs p-1 bg-obsidian border border-line rounded outline-none focus:bg-surface focus:border-iris/30 text-ink placeholder-ink-2"
                      />
                    </div>
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => setShowAddVar(false)}
                        className="text-[10px] text-ink-2 hover:text-ink"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="text-[10px] bg-iris text-white px-2 py-0.5 rounded shadow-[0_0_10px_rgba(99,102,241,0.3)]"
                      >
                        Save
                      </button>
                    </div>
                  </form>
                )}

                {/* Variables List */}
                <div className="flex-1 overflow-y-auto space-y-1">
                  {Object.entries(simulationVariables).map(([k, v]) => (
                    <div
                      key={k}
                      className="flex items-center justify-between px-2 py-1 bg-surface border border-line rounded text-xs font-mono group hover:border-line hover:bg-surface transition-colors"
                    >
                      <span className="text-iris font-semibold truncate max-w-[120px]" title={k}>
                        {k}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className="text-ink font-medium truncate max-w-[110px]"
                          title={String(v)}
                        >
                          {String(v)}
                        </span>
                        <button
                          type="button"
                          onClick={() => deleteSimulationVariable(k)}
                          className="text-ink-2 hover:text-critical-active opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Monospace Execution Logs */}
              <div className="flex-1 bg-obsidian p-4 font-mono text-xs overflow-y-auto space-y-1 text-ink select-text">
                <div className="text-ink-2 border-b border-line pb-2 mb-2 flex items-center justify-between">
                  <span>CONSOLE STREAM LOGS (v1.0.4)</span>
                  <span className="text-[10px] text-iris">
                    STATE: {isDebugging ? 'RUNNING' : 'IDLE'}
                  </span>
                </div>
                <div className="text-ink-2 text-[10px] italic -mt-1 mb-1">
                  {
                    '// Simulação local (mock): percorre os nós/arestas reais deste fluxo no navegador, mas não invoca o Voice Runtime em produção nem provedores de LLM/TTS reais.'
                  }
                </div>
                {simulationLogs.length === 0 && (
                  <div className="text-ink-2 italic py-8 text-center">
                    {"// No logs captured. Click 'Play Flow' to execute step-by-step simulator."}
                  </div>
                )}
                {simulationLogs.map((log, idx) => {
                  let color = 'text-ink-2';
                  if (log.type === 'success') color = 'text-ok-active';
                  if (log.type === 'warn') color = 'text-warning-active';
                  if (log.type === 'error') color = 'text-critical-active';
                  if (log.type === 'event') color = 'text-iris';

                  return (
                    <div
                      key={idx}
                      className="flex items-start gap-2 hover:bg-surface py-0.5 px-1 rounded transition-colors"
                    >
                      <span className="text-ink-2 shrink-0 select-none">[{log.timestamp}]</span>
                      {log.nodeLabel && (
                        <span className="text-iris-active font-bold shrink-0 select-none">
                          [{log.nodeLabel}]
                        </span>
                      )}
                      <span className={color}>{log.message}</span>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}

          {activeTab === 'errors' && (
            <motion.div
              key="errors"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex-1 p-4 overflow-y-auto space-y-2 bg-transparent"
            >
              <div className="flex items-center justify-between border-b border-line pb-2 mb-2">
                <span className="text-xs font-bold text-ink uppercase tracking-wider flex items-center gap-1.5">
                  <Terminal className="w-4 h-4 text-ink-2" /> Compiler Validation Engine
                </span>
                <span className="text-xs text-ink-2">
                  Live background compile updates continuously
                </span>
              </div>

              <ValidationIssuesList issues={issues} />
            </motion.div>
          )}

          {activeTab === 'events' && (
            <div role="status" className="p-4 text-sm text-ink-2">
              Telemetria de chamadas indisponível. Nenhum evento real foi recebido para exibir.
            </div>
          )}
          {activeTab === 'analytics' && (
            <div role="status" className="p-4 text-sm text-ink-2">
              Métricas do fluxo indisponíveis. Não há custo, latência ou qualidade medidos para
              exibir.
            </div>
          )}

          {activeTab === 'catarina' && (
            <motion.div
              key="catarina"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex-1 p-4 flex min-h-0 bg-iris/5"
            >
              {/* Refactoring operations */}
              <div className="w-72 border-r border-line pr-4 flex flex-col gap-2 shrink-0">
                <span className="text-xs font-bold text-iris uppercase tracking-wider">
                  Refatoração e Otimização AI
                </span>
                <p className="text-[11px] text-ink-2 mb-1">
                  Selecione uma otimização com Catarina para reorganizar e calibrar os parâmetros
                  dos nós automaticamente.
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  <button
                    type="button"
                    disabled={isAiLoading}
                    onClick={() => handleAiRefactor('simplify')}
                    className="py-1.5 px-2.5 bg-surface border border-line hover:border-iris/30 hover:bg-surface text-left rounded-md text-xs font-medium text-ink flex items-center justify-between transition-all"
                  >
                    <span>Simplificar Estrutura</span>
                    <Sparkles className="w-3.5 h-3.5 text-iris shrink-0" />
                  </button>
                  <button
                    type="button"
                    disabled={isAiLoading}
                    onClick={() => handleAiRefactor('reduceCost')}
                    className="py-1.5 px-2.5 bg-surface border border-line hover:border-iris/30 hover:bg-surface text-left rounded-md text-xs font-medium text-ink flex items-center justify-between transition-all"
                  >
                    <span>Reduzir Custos (Flash Engines)</span>
                    <Sparkles className="w-3.5 h-3.5 text-iris-active shrink-0" />
                  </button>
                  <button
                    type="button"
                    disabled={isAiLoading}
                    onClick={() => handleAiRefactor('reduceLatency')}
                    className="py-1.5 px-2.5 bg-surface border border-line hover:border-iris/30 hover:bg-surface text-left rounded-md text-xs font-medium text-ink flex items-center justify-between transition-all"
                  >
                    <span>Diminuir Latência Geral</span>
                    <Sparkles className="w-3.5 h-3.5 text-ok-active shrink-0" />
                  </button>
                  <button
                    type="button"
                    disabled={isAiLoading}
                    onClick={() => handleAiRefactor('moreHuman')}
                    className="py-1.5 px-2.5 bg-surface border border-line hover:border-iris/30 hover:bg-surface text-left rounded-md text-xs font-medium text-ink flex items-center justify-between transition-all"
                  >
                    <span>Tornar mais Humano e Empático</span>
                    <Sparkles className="w-3.5 h-3.5 text-brand-2-active shrink-0" />
                  </button>
                </div>
              </div>

              {/* Chat Prompter for AI Node Generator */}
              <div className="flex-1 pl-4 flex flex-col min-h-0">
                <span className="text-xs font-bold text-iris uppercase tracking-wider mb-1 flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-iris" /> Catarina AI Workflow Generator
                </span>
                <p className="text-[11px] text-ink-2 mb-3">
                  Escreva um prompt em linguagem natural para gerar uma arquitetura completa de
                  Voice Agent.
                </p>

                <form
                  onSubmit={handleAiGenerate}
                  className="flex-1 flex flex-col min-h-0 justify-between"
                >
                  <div className="flex-1 min-h-0 bg-obsidian border border-line rounded-lg p-2 flex flex-col">
                    <textarea
                      placeholder="Ex: Crie um fluxo completo para qualificação de leads com confirmação de CPF via voz e busca de FAQs..."
                      aria-label="Prompt em linguagem natural para gerar workflow via IA"
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      disabled={isAiLoading}
                      className="w-full flex-1 text-xs resize-none outline-none text-ink bg-transparent placeholder-ink-2"
                    />
                  </div>

                  <div className="flex items-center justify-between mt-3">
                    <div className="flex gap-1.5">
                      <span
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.currentTarget.click();
                          }
                        }}
                        onClick={() =>
                          setAiPrompt(
                            'Crie um assistente para qualificar leads e agendar reuniões comerciais.',
                          )
                        }
                        className="text-[10px] text-iris bg-iris/20 hover:bg-iris/30 px-2 py-1 rounded cursor-pointer font-medium border border-iris/30 transition-colors"
                      >
                        Qualificar leads
                      </span>
                      <span
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.currentTarget.click();
                          }
                        }}
                        onClick={() =>
                          setAiPrompt('Gere um fluxo de suporte técnico para provedor de internet.')
                        }
                        className="text-[10px] text-iris bg-iris/20 hover:bg-iris/30 px-2 py-1 rounded cursor-pointer font-medium border border-iris/30 transition-colors"
                      >
                        Roteamento Suporte
                      </span>
                    </div>

                    <button
                      type="submit"
                      disabled={isAiLoading || !aiPrompt.trim()}
                      className="py-1.5 px-4 bg-iris hover:bg-iris disabled:bg-surface disabled:text-ink-2 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-[0_0_15px_rgba(99,102,241,0.3)] transition-all shrink-0 border border-iris/30"
                    >
                      {isAiLoading ? (
                        <>
                          <div className="w-3.5 h-3.5 border-2 border-line border-t-white rounded-full animate-spin" />
                          Gerando...
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5 fill-current" /> Gerar Workflow
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
