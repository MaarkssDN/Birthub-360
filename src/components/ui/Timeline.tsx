import { AlertTriangle, CheckCircle2, Clock, Mail, MessageSquare, Phone, User } from 'lucide-react';
import { WhatsAppIcon } from '../brand/CompanyBrandIcon.js';

export interface TimelineItem {
  id: string;
  title: string;
  description?: string;
  timestamp: string;
  /** ISO 8601 opcional p/ `<time dateTime>`; sem ele, timestamp é só texto. */
  dateTime?: string;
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

  // Tipo/canal era comunicado só por ícone+cor (aria-hidden): leitor de
  // tela ouvia título/descrição sem saber se era alerta, WhatsApp etc.
  const typeLabel: Record<NonNullable<TimelineItem['type']>, string> = {
    activity: 'Atividade',
    note: 'Nota',
    status_change: 'Mudança de status',
    alert: 'Alerta',
    whatsapp: 'WhatsApp',
    email: 'E-mail',
    call: 'Ligação',
  };

  const getIcon = (type?: TimelineItem['type']) => {
    switch (type) {
      case 'note':
        return <MessageSquare className="w-3.5 h-3.5 text-blue-400" />;
      case 'status_change':
        return <CheckCircle2 className="w-3.5 h-3.5 text-green-400" />;
      case 'alert':
        return <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />;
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
          <div className="glass-card p-3 rounded-xl border border-line text-xs space-y-1 hover:border-line transition-colors">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-ink">
                {item.type && <span className="sr-only">{typeLabel[item.type]}: </span>}
                {item.title}
              </span>
              <time dateTime={item.dateTime} className="text-[10px] text-ink-2">
                {item.timestamp}
              </time>
            </div>
            {item.description && <p className="text-ink-2 leading-relaxed">{item.description}</p>}
            {item.author && (
              <div className="flex items-center gap-1 text-[10px] text-ink-2 pt-1 border-t border-line">
                <User className="w-3 h-3 text-brand" />
                <span>{item.author}</span>
              </div>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
