import { Component, type ErrorInfo, type ReactNode } from 'react';

export interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, State> {
  public state: State = {
    hasError: false,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary capturou uma falha:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }
      return (
        <div
          role="alert"
          className="p-6 text-center border border-red-500 rounded bg-red-50 dark:bg-red-950/20"
        >
          <h2 className="text-lg font-bold text-red-600 dark:text-red-400">
            Ocorreu um erro inesperado
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            {this.state.error?.message || 'Por favor recarregue a página ou contate o suporte.'}
          </p>
          {/* WCAG 3.2.6 (ajuda consistente): o texto mandava recarregar/contatar
              o suporte, mas não oferecia nenhuma ação — beco sem saída. A ajuda
              oferecida precisa ser acionável no mesmo lugar. */}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 inline-flex min-h-10 items-center justify-center rounded-md border border-input px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2"
          >
            Recarregar a página
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
