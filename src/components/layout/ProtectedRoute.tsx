import { Loader2 } from 'lucide-react';
import { lazy, type ReactNode, Suspense } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext.js';
import { useDailyClosingGate } from '../../contexts/DailyClosingContext.js';

const ChangePasswordGate = lazy(() =>
  import('../../features/auth/components/ChangePasswordGate.js').then((m) => ({
    default: m.ChangePasswordGate,
  })),
);

const DailyClosingGate = lazy(() =>
  import('../../features/commercial-intelligence/components/DailyClosingGate.js').then((m) => ({
    default: m.DailyClosingGate,
  })),
);

const FullScreenLoader = () => (
  <div
    role="status"
    aria-label="Carregando"
    className="min-h-screen bg-bg flex items-center justify-center"
  >
    <Loader2 aria-hidden="true" className="animate-spin text-[var(--brand-primary)] w-8 h-8" />
  </div>
);

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const location = useLocation();
  const { currentUser, isPending } = useAuth();
  const { pendingClosing, markResolved } = useDailyClosingGate();

  if (isPending) {
    return <FullScreenLoader />;
  }

  if (!currentUser) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // Senha temporária/padrão definida por um admin — bloqueia o resto do app até trocar.
  if (currentUser.mustChangePassword) {
    return (
      <Suspense fallback={<FullScreenLoader />}>
        <ChangePasswordGate />
      </Suspense>
    );
  }

  // `pendingClosing` só fica definido depois que `DailyClosingProvider` checa (uma vez por sessão,
  // não a cada troca de rota) se há um fechamento de Plano Diário em aberto — ver
  // DailyClosingContext.tsx. Enquanto isso não resolve, mostramos o mesmo loader do restante do
  // gate para não piscar conteúdo e em seguida bloquear.
  if (pendingClosing === undefined) {
    return <FullScreenLoader />;
  }

  if (pendingClosing.pending) {
    return (
      <Suspense fallback={<FullScreenLoader />}>
        <DailyClosingGate pending={pendingClosing} onClosed={markResolved} />
      </Suspense>
    );
  }

  return <>{children}</>;
}
