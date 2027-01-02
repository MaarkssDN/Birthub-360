import { Check, ChevronDown, ChevronRight, ListChecks, PlugZap, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '../ui/Button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/Card.js';
import { cn } from '../../lib/utils.js';
import {
  type ActivationEvidence,
  deriveActivationChecklist,
  resumeMessage,
  shouldShowActivationChecklist,
} from './activationChecklist.js';

/**
 * N66 — Checklist de ativação interativo (37 Suri).
 * Marca só com evidência do sistema (activationChecklist.ts); aqui é só a
 * apresentação: próximo passo em destaque, minimizar, dispensar e reaparecer
 * se a conexão cair. Quem monta passa `evidence` do backend e `onNavigate`
 * (rotas são da 31 Noa — este componente não importa o roteador).
 * Textos em pt-BR; chaves de i18n ficam como handoff para 39 Tina.
 */
export interface ActivationChecklistProps {
  evidence: ActivationEvidence;
  onNavigate: (path: string) => void;
  /** Chave por usuário/tenant para lembrar minimizar/dispensar neste navegador. */
  storageKey?: string;
  /** Chamado quando a pessoa dispensa (registrar a escolha no backend). */
  onDismiss?: () => void;
}

function readStored(key: string | undefined, suffix: string): string | null {
  if (!key || typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(`${key}:${suffix}`);
  } catch {
    return null;
  }
}

function formatDoneAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `feito em ${date.toLocaleDateString('pt-BR')}`;
}

export function ActivationChecklist({
  evidence,
  onNavigate,
  storageKey,
  onDismiss,
}: ActivationChecklistProps) {
  const checklist = useMemo(() => deriveActivationChecklist(evidence), [evidence]);
  const [dismissedAt, setDismissedAt] = useState<string | null>(() =>
    readStored(storageKey, 'dismissed-at'),
  );
  const [minimized, setMinimized] = useState<boolean>(
    () => readStored(storageKey, 'minimized') === 'true',
  );

  useEffect(() => {
    setDismissedAt(readStored(storageKey, 'dismissed-at'));
    setMinimized(readStored(storageKey, 'minimized') === 'true');
  }, [storageKey]);

  const persist = (suffix: string, value: string | null) => {
    if (!storageKey || typeof window === 'undefined') return;
    try {
      if (value === null) window.localStorage.removeItem(`${storageKey}:${suffix}`);
      else window.localStorage.setItem(`${storageKey}:${suffix}`, value);
    } catch {
      // Preferência de tela não pode quebrar o onboarding.
    }
  };

  if (!shouldShowActivationChecklist(checklist, dismissedAt, evidence)) return null;

  const resume = resumeMessage(checklist);

  return (
    <Card variant="panel" padding="none" className="shadow-card">
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <div className="flex items-start gap-3">
          <div
            className={cn(
              'rounded-xl p-2',
              checklist.needsReconnect ? 'bg-warning/10 text-warning' : 'bg-brand/10 text-brand',
            )}
          >
            {checklist.needsReconnect ? (
              <PlugZap className="h-5 w-5" aria-hidden="true" />
            ) : (
              <ListChecks className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div>
            <CardTitle className="text-base">
              {checklist.needsReconnect
                ? 'Sua conexão com o CRM caiu'
                : `Para deixar tudo pronto: ${checklist.completedCount} de ${checklist.totalCount}`}
            </CardTitle>
            <CardDescription className="mt-1 max-w-2xl" aria-live="polite">
              {resume ??
                'Reconecte para seus relatórios voltarem a se atualizar sozinhos.'}
            </CardDescription>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={!minimized}
            aria-label={minimized ? 'Expandir checklist' : 'Minimizar checklist'}
            onClick={() => {
              setMinimized((current) => {
                persist('minimized', String(!current));
                return !current;
              });
            }}
          >
            <ChevronDown
              className={cn('h-4 w-4 transition-transform', minimized && '-rotate-90')}
              aria-hidden="true"
            />
          </Button>
          {!checklist.needsReconnect && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Não mostrar mais este checklist"
              onClick={() => {
                const now = new Date().toISOString();
                setDismissedAt(now);
                persist('dismissed-at', now);
                onDismiss?.();
              }}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      </CardHeader>

      {!minimized && (
        <CardContent className="space-y-4">
          <div
            className="h-2 overflow-hidden rounded-full bg-surface-2"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={checklist.totalCount}
            aria-valuenow={checklist.completedCount}
            aria-label={`${checklist.completedCount} de ${checklist.totalCount} passos concluídos`}
          >
            <div
              className="h-full rounded-full bg-brand transition-all"
              style={{ width: `${checklist.progressPercent}%` }}
            />
          </div>

          <ul className="space-y-2">
            {checklist.items
              .filter((item) => item.status !== 'not-applicable')
              .map((item) => {
                const done = item.status === 'done';
                const isNext = item.status === 'next';
                const blocked = item.status === 'blocked';
                return (
                  <li
                    key={item.id}
                    aria-current={isNext ? 'step' : undefined}
                    className={cn(
                      'flex items-start gap-3 rounded-2xl border p-4',
                      done && 'border-ok/30 bg-ok/5',
                      isNext && 'border-brand/40 bg-brand/5',
                      !done && !isNext && 'border-line bg-surface-2/50',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border',
                        done
                          ? 'border-ok/40 bg-ok/15 text-ok'
                          : 'border-line bg-surface text-ink-2',
                      )}
                    >
                      {done && <Check className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className={cn('text-sm font-bold text-ink', done && 'line-through')}>
                        {item.title}
                        <span className="sr-only">
                          {done ? ' (concluído)' : isNext ? ' (próximo passo)' : ''}
                        </span>
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-ink-2">
                        {done && item.completedAt
                          ? formatDoneAt(item.completedAt)
                          : blocked
                            ? item.blockedReason
                            : item.description}
                      </p>
                    </div>
                    {!done && (
                      <Button
                        type="button"
                        variant={isNext ? 'default' : 'outline'}
                        size="sm"
                        disabled={blocked}
                        onClick={() => onNavigate(item.path)}
                        className="shrink-0"
                      >
                        {item.actionLabel}
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    )}
                  </li>
                );
              })}
          </ul>
        </CardContent>
      )}
    </Card>
  );
}
