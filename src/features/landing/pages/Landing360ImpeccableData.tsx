import {
  BarChart3,
  Bot,
  Compass,
  Database,
  Headphones,
  LineChart,
  Lock,
  Network,
  Settings,
  Share2,
  Shield,
  ShieldCheck,
  Smartphone,
  Target,
  Zap,
} from 'lucide-react';
import { useInView, useMotionValueEvent, useSpring } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';

// Dados estáticos e CountUp extraídos verbatim de Landing360Impeccable.tsx
// (DEM-20261210-HOTSPOTS-MODULARIZACAO): nenhuma mudança de conteúdo.

/* ─── Data ─────────────────────────────────────────────────────────────── */
export const PILLARS = [
  {
    id: '01',
    title: 'Hub Comercial',
    desc: 'Pipeline kanban, gestão de negócios, propostas e cadastro unificado.',
    icon: Compass,
    color: 'brand' as const,
    kpi: 'Pipeline 360°',
  },
  {
    id: '02',
    title: 'Inteligência de Mercado',
    desc: 'Prospecção a partir de CNPJ e fontes confirmadas na contratação.',
    icon: Target,
    color: 'accent' as const,
    kpi: 'Prospecção multi-fonte',
  },
  {
    id: '03',
    title: 'Orquestração de Vendas',
    desc: 'Cadências com opt-out e rate limit.',
    icon: Network,
    color: 'gold' as const,
    kpi: 'Cadências inteligentes',
  },
  {
    id: '04',
    title: 'Performance Comercial',
    desc: 'Conversão, metas e produtividade nos relatórios da plataforma.',
    icon: BarChart3,
    color: 'brand' as const,
    kpi: 'Relatórios e metas',
  },
  {
    id: '05',
    title: 'Previsibilidade Comercial',
    desc: 'Pipeline ponderado e metas comerciais registradas.',
    icon: LineChart,
    color: 'iris' as const,
    kpi: 'Forecast e metas',
  },
  {
    id: '06',
    title: 'Inteligência Artificial',
    desc: 'Copiloto contextual com aprovação humana.',
    icon: Bot,
    color: 'iris' as const,
    kpi: 'Copiloto comercial',
  },
  {
    id: '07',
    title: 'Automação & Conectividade',
    desc: 'Motor de regras, dry-run, versionamento e scanners.',
    icon: Zap,
    color: 'gold' as const,
    kpi: 'Motor de regras',
  },
  {
    id: '08',
    title: 'Engajamento Comercial',
    desc: 'Conversas de WhatsApp registradas na linha do tempo.',
    icon: Headphones,
    color: 'accent' as const,
    kpi: 'WhatsApp e interações',
  },
  {
    id: '09',
    title: 'Administração e Operações',
    desc: 'Settings, equipe, papéis, acesso e audit trail.',
    icon: Settings,
    color: 'brand' as const,
    kpi: 'Governança',
  },
  {
    id: '10',
    title: 'Mobile & Field Sales',
    desc: 'Registro de reuniões e atividades de campo.',
    icon: Smartphone,
    color: 'gold' as const,
    kpi: 'Vendas em campo',
  },
  {
    id: '11',
    title: 'Social Selling',
    desc: 'Registro de interações sociais na linha do tempo.',
    icon: Share2,
    color: 'accent' as const,
    kpi: 'Selling social',
  },
] as const;
export const METRICS = [
  { value: 1, suffix: '', label: 'Copiloto IA', detail: 'Com aprovação humana' },
  { value: 360, suffix: '°', label: 'Visão do Cliente', detail: 'Prospecção ao fechamento' },
  { value: 11, suffix: '', label: 'Módulos', detail: 'Integrados à plataforma' },
  { value: 1, suffix: '', label: 'Camada de governança', detail: 'RBAC, LGPD e auditoria' },
] as const;
export const FLOW = [
  { title: 'Conecte dados', desc: 'Bitrix24, WhatsApp e webhooks nas integrações do catálogo.' },
  { title: 'IA prioriza', desc: 'Leads qualificados e riscos identificados.' },
  { title: 'Equipe executa', desc: 'Playbooks e cadências automatizadas.' },
  { title: 'Acompanhe', desc: 'Pipeline ponderado e metas registradas.' },
] as const;
export const INTEGRATIONS = ['Bitrix24', 'WhatsApp Oficial', 'Webhooks & REST'];
export const SECURITY = [
  { icon: ShieldCheck, title: 'Multi-tenancy RLS', desc: 'Isolamento por organização.' },
  { icon: Lock, title: 'Consentimento', desc: 'Opt-out registrado.' },
  { icon: Shield, title: 'Auditoria', desc: 'Logs e trilha de decisões.' },
  { icon: Database, title: 'Backup', desc: 'Recuperação e replicação.' },
] as const;
export type PColor = (typeof PILLARS)[number]['color'];
export const CM: Record<PColor, string> = {
  brand: 'lp-card-icon--brand',
  accent: 'lp-card-icon--accent',
  gold: 'lp-card-icon--gold',
  iris: 'lp-card-icon--iris',
};
export const fanAngles = [-10, 7, -5, 9, -8, 6, -11, 4, -7, 10, -6];

/* ─── CountUp ──────────────────────────────────────────────────────────── */
export function CountUp({
  to,
  suffix = '',
  decimals = 0,
}: {
  to: number;
  suffix?: string;
  decimals?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: '-40px' });
  const spring = useSpring(0, { stiffness: 40, damping: 20 });
  const [d, setD] = useState('0');
  useEffect(() => {
    if (inView) spring.set(to);
  }, [inView, spring, to]);
  useMotionValueEvent(spring, 'change', (v) => setD(v.toFixed(decimals)));
  return (
    <span ref={ref}>
      {d}
      {suffix}
    </span>
  );
}
