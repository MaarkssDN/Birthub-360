import { AlertCircle, CheckCircle2, Clock, Mail, MessageSquare, Phone, User } from 'lucide-react';
import { WhatsAppIcon } from '../brand/CompanyBrandIcon.js';

export interface TimelineItem {
  id: string;
  title: string;
  description?: string;
  timestamp: string;
  author?: string;
  /** `whatsapp`/`email`/`call` identificam a origem quando este item vem da central unificada de
   * conversas (LeadDetailDrawer) em vez de um evento nativo do CRM — cada um com ícone próprio
   * pra dar pra distinguir o canal num relance, o ponto central de uma central "unificada". */
  type?: 'activity' | 'note' | 'status_change' | 'alert' | 'whatsapp' | 'email' | 'call';
}

interface TimelineProps {
  items: TimelineItem[];
  emptyMessage?: string;
}

export function Timeline({
  items,
  emptyMessage = 'Nenhuma atividade registrada ainda.',
}: TimelineProps) {
  if (!items || items.length === 0) {
    return (
      <div className="text-center py-6 text-xs text-ink-2 italic bg-surface-2 rounded-xl border border-line">
        {emptyMessage}
      </div>
    );
  }

  const getIcon = (type?: TimelineItem['type']) => {
    switch (type) {
      case 'note':
        return <MessageSquare className="w-3.5 h-3.5 text-info-active dark:text-info" />;
      case 'status_change':
        return <CheckCircle2 className="w-3.5 h-3.5 text-ok-active dark:text-ok" />;
      case 'alert':
        return <AlertCircle className="w-3.5 h-3.5 text-warn-active dark:text-warn" />;
      case 'whatsapp':
        return <WhatsAppIcon className="w-3.5 h-3.5" />;
      case 'email':
        return <Mail className="w-3.5 h-3.5 text-info-active dark:text-info" />;
      case 'call':
        return <Phone className="w-3.5 h-3.5 text-iris-active dark:text-accent-violet" />;
      default:
        return <Clock className="w-3.5 h-3.5 text-brand" />;
    }
  };

  const channelLabel: Record<NonNullable<TimelineItem['type']>, string> = {
    activity: 'Atividade',
    note: 'Nota',
    status_change: 'Mudança de status',
    alert: 'Alerta',
    whatsapp: 'WhatsApp',
    email: 'E-mail',
    call: 'Ligação',
  };

  return (
    <ol className="relative pl-6 space-y-6 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-line">
      {items.map((item) => (
        <li key={item.id} className="relative group">
          <div
            aria-hidden="true"
            className="absolute -left-6 top-0.5 w-5 h-5 rounded-full bg-surface-2 border border-line flex items-center justify-center shadow-md"
          >
            {getIcon(item.type)}
          </div>
          <span className="sr-only">{channelLabel[item.type ?? 'activity']}: </span>
          <div className="glass-card p-3 rounded-xl border border-line text-xs space-y-1 hover:border-line transition-colors">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-ink">{item.title}</span>
              <span className="text-xs text-ink-2">{item.timestamp}</span>
            </div>
            {item.description && <p className="text-ink-2 leading-relaxed">{item.description}</p>}
            {item.author && (
              <div className="flex items-center gap-1 text-xs text-ink-2 pt-1 border-t border-line">
                <User className="w-3 h-3 text-brand" aria-hidden="true" />
                <span>{item.author}</span>
              </div>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
