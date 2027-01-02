import { useCallback, useEffect, useState } from 'react';
import { clientLogger } from '../lib/clientLogger.js';
import { toast } from '../lib/toast.js';

/** Estado/ações da conexão WhatsApp (Baileys) na tela de Integrações — extraído de Integrations.tsx (FRONT-006). */
export function useWhatsAppIntegration() {
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [status, setStatus] = useState<string>('disconnected');
  const [loading, setLoading] = useState(false);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/whatsapp/status');
      const data = await res.json();
      if (data.success) {
        setStatus(data.data.status);
        setQrCode(data.data.qr);
      }
    } catch (error: any) {
      clientLogger.error({ err: error }, 'Failed to fetch WhatsApp status');
    }
  }, []);

  useEffect(() => {
    fetchStatus();
    const interval = setInterval(fetchStatus, 3000);
    return () => clearInterval(interval);
  }, [fetchStatus]);

  const handleConnect = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/whatsapp/connect', { method: 'POST' });
      const data = await res.json().catch(() => null);
      // fetch não lança em erro HTTP: sem esta checagem, um 403/500 passava em
      // silêncio e a tela seguia como se o pedido tivesse sido aceito (B-09).
      if (!res.ok || data?.success === false) {
        throw new Error(data?.error || 'Não foi possível conectar o WhatsApp.');
      }
    } catch (error: any) {
      clientLogger.error({ err: error }, 'Failed to connect');
      toast.error(error?.message || 'Não foi possível conectar o WhatsApp.');
    } finally {
      setLoading(false);
    }
  };

  const handleDisconnect = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/whatsapp/disconnect', { method: 'POST' });
      const data = await res.json().catch(() => null);
      // Só marca desconectado após confirmação do servidor: antes, um erro HTTP
      // (fetch não lança) mostrava "Desconectado" com a sessão ainda ativa (B-09).
      if (!res.ok || data?.success === false) {
        throw new Error(data?.error || 'Não foi possível desconectar o WhatsApp.');
      }
      setStatus('disconnected');
      setQrCode(null);
    } catch (error: any) {
      clientLogger.error({ err: error }, 'Failed to disconnect');
      toast.error(error?.message || 'Não foi possível desconectar o WhatsApp.');
    } finally {
      setLoading(false);
    }
  };

  return { qrCode, status, loading, handleConnect, handleDisconnect };
}
