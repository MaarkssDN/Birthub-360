import {
  Building2,
  Layers,
  LineChart,
  PhoneCall,
  Settings,
  Share2,
  Smartphone,
  Sparkles,
  Target,
  TrendingUp,
  Workflow,
  Zap,
} from 'lucide-react';
import type React from 'react';
import { BirthHubLogo } from '@/components/brand/BirthHubLogo';

// 11 MÓDULOS ADAPTATIVOS (8 Pilares Centrais + 3 Complementares — BENTO GRID REFINADO)
export const ADAPTIVE_PILLARS: AdaptivePillar[] = pillarsData;

// ECOSSISTEMA DE INTEGRAÇÕES OFICIAIS
export const ADAPTIVE_INTEGRATIONS: AdaptiveIntegration[] = integrationsData;

export function renderPillarIcon(num: string) {
  switch (num) {
    case '01':
      return <Layers className="w-5 h-5 text-[#00D4FF]" />;
    case '02':
      return <Target className="w-5 h-5 text-[#FF2D9B]" />;
    case '03':
      return <Workflow className="w-5 h-5 text-[#FFC107]" />;
    case '04':
      return <TrendingUp className="w-5 h-5 text-[#8B7DFF]" />;
    case '05':
      return <LineChart className="w-5 h-5 text-[#00D4FF]" />;
    case '06':
      return <Sparkles className="w-5 h-5 text-[#FF2D9B]" />;
    case '07':
      return <Zap className="w-5 h-5 text-[#FFC107]" />;
    case '08':
      return <PhoneCall className="w-5 h-5 text-[#8B7DFF]" />;
    case '09':
      return <Settings className="w-5 h-5 text-[#00D4FF]" />;
    case '10':
      return <Smartphone className="w-5 h-5 text-[#FF2D9B]" />;
    case '11':
      return <Share2 className="w-5 h-5 text-[#FFC107]" />;
    default:
      return <Building2 className="w-5 h-5" />;
  }
}

export function renderPillarVisual(num: string) {
  switch (num) {
    case '01':
      return (
        <div className="b360-p-float b360-pf1" aria-hidden="true">
          <b>Pipeline unificado · exemplo</b>
          <div className="b360-pf-row">
            <span>
              Qualificação<em>R$ 145k</em>
            </span>
            <span>
              Proposta<em>R$ 280k</em>
            </span>
          </div>
        </div>
      );
    case '04':
      return (
        <div className="b360-p-float b360-pf4" aria-hidden="true">
          <b>Taxa de conversão · simulação</b>
          <div className="b360-pf-bar">
            <i />
          </div>
          <div className="b360-pf-meta">
            <span>Ciclo 18,2 dias</span>
            <strong>+24,8%</strong>
          </div>
        </div>
      );
    case '06':
      return (
        <div className="b360-p-float b360-pf6" aria-hidden="true">
          <b>NBA · simulação contextual</b>
          <span>Enviar proposta parcelada com ROI estimado em 45 dias.</span>
        </div>
      );
    case '08':
      return (
        <div className="b360-p-float b360-pf8" aria-hidden="true">
          <b>Chamada transcrita · exemplo</b>
          <div className="b360-pf-meta">
            <span>Sentimento simulado</span>
            <strong>94% positivo</strong>
          </div>
          <div className="b360-pf-wave">
            <i style={{ '--h': '8px' } as React.CSSProperties} />
            <i style={{ '--h': '16px' } as React.CSSProperties} />
            <i style={{ '--h': '24px' } as React.CSSProperties} />
            <i style={{ '--h': '12px' } as React.CSSProperties} />
            <i style={{ '--h': '20px' } as React.CSSProperties} />
            <i style={{ '--h': '26px' } as React.CSSProperties} />
            <i style={{ '--h': '14px' } as React.CSSProperties} />
            <i style={{ '--h': '22px' } as React.CSSProperties} />
            <i style={{ '--h': '10px' } as React.CSSProperties} />
            <i style={{ '--h': '18px' } as React.CSSProperties} />
            <i style={{ '--h': '24px' } as React.CSSProperties} />
            <i style={{ '--h': '12px' } as React.CSSProperties} />
          </div>
        </div>
      );
    default:
      return null;
  }
}

// MÓDULOS DO COMMAND CENTER SANDBOX (11 MÓDULOS OFICIAIS DA PLATAFORMA)
export const COMMAND_MODULES: CommandModule[] = commandModulesData;

export function BH360LogoMark({ size = 40 }: { size?: number }) {
  return (
    <span style={{ width: size, height: size }} className="inline-block relative shrink-0">
      <BirthHubLogo
        variant="icon"
        title="Birth Hub 360°"
        className="w-full h-full"
        animated={true}
      />
    </span>
  );
}
