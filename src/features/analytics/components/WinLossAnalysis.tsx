import { Brain, ChevronRight, Loader2, TrendingDown, TrendingUp } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { useEffect, useState } from 'react';
import {
  ErrorState,
  LoadingState,
  StaleDataIndicator,
} from '../../../components/feedback/index.js';
import { Button } from '../../../components/ui/Button.js';
import { Card } from '../../../components/ui/Card.js';
import { PageTitleCard } from '../../../components/ui/PageTitleCard.js';
import { api } from '../../../lib/api.js';
import { EASE_OUT_EXPO, MOTION_DURATION } from '../../../lib/motion.js';
import { type AnalyticsDashboard, analyticsApi } from '../analytics.api.js';

interface WinLossResult {
  analysis: string;
  generatedAt?: string;
}

function parseAnalysisSections(text: string): { title: string; content: string; icon: string }[] {
  const lines = text.split('\n').filter((l) => l.trim());
  const sections: { title: string; content: string; icon: string }[] = [];

  let currentSection: { title: string; content: string; icon: string } | null = null;
  const icons = ['🏆', '⚠️', '💡'];
  let iconIdx = 0;

  for (const line of lines) {
    const isHeader = /^(\d+\.|##|###|\*\*[^*]+\*\*)/.test(line.trim());
    if (isHeader) {
      if (currentSection) sections.push(currentSection);
      currentSection = {
        title: line
          .replace(/^(\d+\.|##|###|\*\*|\*)/g, '')
          .replace(/\*\*$/g, '')
          .trim(),
        content: '',
        icon: icons[iconIdx % icons.length],
      };
      iconIdx++;
    } else if (currentSection) {
      currentSection.content += (currentSection.content ? '\n' : '') + line.trim();
    } else {
      currentSection = { title: 'Análise', content: line.trim(), icon: icons[0] };
    }
  }
  if (currentSection) sections.push(currentSection);

  return sections.length > 0
    ? sections
    : [{ title: 'Análise Completa', content: text, icon: '📊' }];
}

interface LatestWinLossReport {
  id: string;
  content: string;
  source: 'WEEKLY_WIN_LOSS_AUTO' | 'WIN_LOSS_ON_DEMAND';
  createdAt: string;
}

export function WinLossAnalysis() {
  const reduceMotion = useReducedMotion();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<WinLossResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resultSource, setResultSource] = useState<LatestWinLossReport['source'] | null>(null);

  // Contexto numérico real (mesma API já usada por Analytics.tsx, janela mínima aceita pelo
  // backend) — dá números reais visíveis mesmo antes/sem nunca rodar a análise de IA, que é cara
  // (achado do Piloto 009: esta tela era 100% prosa gerada, zero número real visível de imediato).
  const [snapshot, setSnapshot] = useState<AnalyticsDashboard | null>(null);
  useEffect(() => {
    analyticsApi
      .dashboard(3)
      .then(setSnapshot)
      .catch(() => setSnapshot(null));
  }, []);
  const topLossReason = snapshot?.lostReasons?.[0];

  // REVOPS-004 (onda 5): a varredura automática de sexta às 19h agora é persistida — carrega o
  // último resultado (automático OU manual, o que for mais recente) ao montar a tela, em vez de só
  // mostrar algo depois que a pessoa clica no botão.
  useEffect(() => {
    api
      .get<{ success: boolean; data: LatestWinLossReport | null }>(
        '/api/intelligence/win-loss-analysis/latest',
      )
      .then((res) => {
        if (!res.data) return;
        setResult({ analysis: res.data.content, generatedAt: res.data.createdAt });
        setResultSource(res.data.source);
      })
      .catch(() => {
        /* sem resultado prévio ainda — tela segue mostrando o card de introdução normalmente */
      });
  }, []);

  const runAnalysis = async () => {
    setLoading(true);
    setError(null);
    // Não apaga a análise anterior: se a nova falhar, ela continua visível
    // com banner stale em vez de a tela voltar ao card de introdução.

    try {
      // Disparamos o job de análise via API e aguardamos o resultado
      const data = await api.post<WinLossResult>('/api/intelligence/win-loss-analysis', {});
      setResult({ ...data, generatedAt: new Date().toISOString() });
      setResultSource('WIN_LOSS_ON_DEMAND');
    } catch (err: any) {
      setError((err as Error).message || 'Falha ao gerar análise Win/Loss');
    } finally {
      setLoading(false);
    }
  };

  const sections = result?.analysis ? parseAnalysisSections(result.analysis) : [];

  return (
    <div className="flex-1 overflow-y-auto bg-transparent p-8">
      {/* Entrada da vista: só transform/opacity, 240 ms (token --dur-base),
          sem animação com prefers-reduced-motion. */}
      <motion.div
        className="max-w-4xl mx-auto space-y-6"
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: MOTION_DURATION.base, ease: EASE_OUT_EXPO }}
      >
        {/* Header */}
        <PageTitleCard
          title="Win / Loss Analysis"
          subtitle="IA analisa padrões de vitórias e derrotas comerciais da semana"
          icon={<Brain className="h-5 w-5" />}
          accent="iris"
          actions={
            <Button variant="default" onClick={runAnalysis} disabled={loading} className="shrink-0">
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Analisando…
                </>
              ) : (
                <>
                  <Brain className="w-4 h-4" />
                  Rodar Análise
                </>
              )}
            </Button>
          }
        />

        {/* Contexto numérico real, sempre visível — não depende de rodar a análise de IA */}
        {snapshot && !snapshot.isEmpty && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Card variant="stat" padding="sm">
              <p className="text-[11px] uppercase tracking-wide text-ink-2 font-semibold">
                Ganhos no mês
              </p>
              <p className="text-2xl font-black mt-1 text-ok-active dark:text-ok">
                {snapshot.overview.closedThisMonth}
              </p>
            </Card>
            <Card variant="stat" padding="sm">
              <p className="text-[11px] uppercase tracking-wide text-ink-2 font-semibold">
                Perdidos no mês
              </p>
              <p className="text-2xl font-black mt-1 text-critical">
                {snapshot.overview.lostThisMonth}
              </p>
            </Card>
            <Card variant="stat" padding="sm">
              <p className="text-[11px] uppercase tracking-wide text-ink-2 font-semibold">
                Principal motivo de perda
              </p>
              <p className="text-lg font-black mt-1 text-ink truncate">
                {topLossReason ? `${topLossReason.label} (${topLossReason.count})` : '—'}
              </p>
            </Card>
          </div>
        )}

        {/* Intro card */}
        {!result && !loading && !error && (
          <Card padding="lg" className="text-center border-dashed">
            <div className="flex flex-col items-center gap-4 py-6">
              <div className="flex gap-6 text-4xl">
                <TrendingUp className="w-12 h-12 text-ok-active dark:text-ok" />
                <TrendingDown className="w-12 h-12 text-critical" />
              </div>
              <h3 className="text-lg font-bold text-title-default">
                Análise Inteligente de Ciclos Comerciais
              </h3>
              <p className="text-sm text-ink-2 max-w-lg">
                A IA examina as transcrições de WhatsApp, timelines e resultados dos leads fechados
                nos últimos 7 dias. Ela identifica padrões de compra, objeções recorrentes e gera 3
                recomendações práticas para o time comercial.
              </p>
              <div className="grid grid-cols-3 gap-4 mt-2 w-full max-w-md">
                {['🏆 O que funcionou', '⚠️ Objeções encontradas', '💡 Melhorias práticas'].map(
                  (item, i) => (
                    <div
                      key={i}
                      className="bg-surface-2 rounded-lg p-3 text-center border border-line"
                    >
                      <p className="text-xs text-ink-2">{item}</p>
                    </div>
                  ),
                )}
              </div>
              <Button variant="default" onClick={runAnalysis} className="mt-2">
                <Brain className="w-4 h-4" />
                Gerar Análise Agora
              </Button>
            </div>
          </Card>
        )}

        {/* Loading state — anunciado (role=status/aria-busy); etapas são decorativas */}
        {loading && (
          <Card padding="lg" className="text-center">
            <LoadingState label="IA analisando os dados…" className="flex justify-center" />
            <p className="text-sm text-ink-2 mt-2">
              Processando transcrições de WhatsApp, timelines de atividades e histórico de leads
              fechados desta semana.
            </p>
            <div className="mt-4 flex justify-center gap-2" aria-hidden="true">
              {['Lendo leads fechados', 'Cruzando padrões', 'Gerando insights'].map((step, i) => (
                <span
                  key={i}
                  className="text-[10px] bg-surface-2 border border-line px-2 py-1 rounded-full text-ink-2 motion-safe:animate-pulse"
                  style={{ animationDelay: `${i * 0.3}s` }}
                >
                  {step}
                </span>
              ))}
            </div>
          </Card>
        )}

        {/* Error state */}
        {error && (
          <Card padding="lg" className="text-center border-red-500/20">
            <div role="alert">
              <AlertCircle className="w-8 h-8 mx-auto mb-3 text-critical" aria-hidden="true" />
              <p className="text-sm font-semibold text-ink mb-1">Falha ao gerar análise</p>
              <p className="text-xs text-ink-2 mb-4">{error}</p>
            </div>
            <Button variant="outline" onClick={runAnalysis}>
              Tentar novamente
            </Button>
          </Card>
        {/* Error state — com análise anterior, degrada para stale sem escondê-la */}
        {error && result && (
          <StaleDataIndicator
            message={`Falha ao gerar nova análise (${error}) — exibindo a análise anterior.`}
            lastUpdated={result.generatedAt}
            onRefresh={runAnalysis}
            isRefreshing={loading}
          />
        )}
        {error && !result && (
          <ErrorState title="Falha ao gerar análise" message={error} onRetry={runAnalysis} />
        )}

        {/* Results */}
        {result && sections.length > 0 && (
          <div className="space-y-4">
            {result.generatedAt && (
              <p className="text-[11px] text-ink-2 text-right">
                Gerado em {new Date(result.generatedAt).toLocaleString('pt-BR')}
              </p>
            )}

            {sections.map((section, i) => (
              <Card key={i} padding="lg" className="hover:border-brand/40 transition-colors">
                <div className="flex items-start gap-3">
                  <span className="text-2xl shrink-0 mt-0.5">{section.icon}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-iris-active dark:text-accent-violet bg-iris/10 px-2 py-0.5 rounded-full">
                        Insight {i + 1}
                      </span>
                      <ChevronRight className="w-3 h-3 text-ink-2" />
                    </div>
                    <h3 className="text-sm font-bold text-title-default mb-2">{section.title}</h3>
                    <p className="text-sm text-ink-2 leading-relaxed whitespace-pre-wrap">
                      {section.content}
                    </p>
                  </div>
                </div>
              </Card>
            ))}

            <Card padding="sm" className="border-dashed text-center">
              <p className="text-xs text-ink-2">
                {resultSource === 'WEEKLY_WIN_LOSS_AUTO'
                  ? '💡 Este é o resultado da varredura automática de sexta às 19h — clique em "Rodar Análise" para gerar um novo agora com os dados mais recentes.'
                  : '💡 Resultado da última análise disparada manualmente. Uma varredura automática também roda toda sexta às 19h.'}
              </p>
            </Card>
          </div>
        )}
      </motion.div>
    </div>
  );
}
