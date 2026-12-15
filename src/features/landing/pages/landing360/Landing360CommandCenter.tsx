import { B360CountUp } from '../../components/CinematicFX.js';

// Extraído verbatim de ../Landing360.tsx (DEM-20261210-HOTSPOTS-MODULARIZACAO).
// Refatoração mecânica: JSX/estado movidos sem alteração de conteúdo, ordem ou props.
/** MODO 2: COMMAND CENTER (SANDBOX INTERATIVO) — sidebar + conteúdo central. */
import { BH360LogoMark, COMMAND_MODULES } from './landing360.data.js';
interface Landing360CommandCenterProps {
  handleOpenModal: (title: string, desc: string, pillarNum?: string) => void;
}

export function Landing360CommandCenter({ handleOpenModal }: Landing360CommandCenterProps) {
  return (
    <div className="b360-shell b360-dashboard-layout">
      {/* Sidebar */}
      <aside className="b360-side" aria-label="Módulos da Plataforma">
        <div className="b360-side-brand">
          <BH360LogoMark size={28} />
          <span className="font-bold b360-sidebar-wordmark">
            Birth Hub <strong className="text-pink-500">360°</strong>
          </span>
        </div>
        <small>PRINCIPAL</small>
        <button
          type="button"
          className="b360-active"
          onClick={() =>
            handleOpenModal(
              'Command Center',
              'Centro unificado de operações de receita e monitoramento operacional.',
            )
          }
        >
          <span className="b360-dot" /> Command Center
        </button>
        <button
          type="button"
          onClick={() =>
            handleOpenModal(
              'Inteligência Comercial',
              'Copiloto de IA, Next Best Action (NBA), diagnóstico de gargalos e recomendações de deals.',
            )
          }
        >
          ✧ Inteligência
        </button>
        <button
          type="button"
          onClick={() =>
            handleOpenModal(
              'CRM 360°',
              'Pipeline unificado, visualização de negócios por valor e previsão ponderada.',
            )
          }
        >
          ▦ CRM
        </button>
        <button
          type="button"
          onClick={() =>
            handleOpenModal(
              'Prospecção B2B',
              'Enriquecimento de contas a partir de dados cadastrais e sinais comerciais registrados.',
            )
          }
        >
          ◎ Prospecção
        </button>
        <button
          type="button"
          onClick={() =>
            handleOpenModal(
              'Automações',
              'Regras de automação, cadências de follow-up e sincronização de eventos pelos conectores disponíveis.',
            )
          }
        >
          ⌘ Automações
        </button>
        <button
          type="button"
          onClick={() =>
            handleOpenModal(
              'WhatsApp',
              'Conversas registradas na linha do tempo do contato, com opt-in auditável.',
            )
          }
        >
          ◈ WhatsApp
        </button>
        <small>CONTROLE</small>
        <button
          type="button"
          onClick={() =>
            handleOpenModal(
              'Governança & RLS',
              'Isolamento por organização, controle de papéis e gestão de consentimento.',
            )
          }
        >
          ◉ Governança
        </button>
        <button
          type="button"
          onClick={() =>
            handleOpenModal(
              'Central de Integrações',
              'Conectores disponíveis hoje: Bitrix24, WhatsApp Oficial e webhooks.',
            )
          }
        >
          ⥈ Integrações
        </button>
      </aside>

      {/* Conteúdo Central do Command Center */}
      <div>
        <div className="b360-dash-header">
          <div>
            <div className="b360-eyebrow">SEU CENTRO DE OPERAÇÕES</div>
            <h1>Command Center</h1>
            <p>Pipeline, operações e indicadores em uma única tela.</p>
          </div>
          <button
            className="b360-aurora b360-small"
            type="button"
            onClick={() =>
              handleOpenModal(
                'Nova Missão Comercial',
                'Defina o objetivo operacional: prospecção ativa, auditoria de gargalos ou cadência multicanal.',
              )
            }
          >
            <span className="b360-aurora-inner">+ Nova missão</span>
          </button>
        </div>

        {/* Card do Supervisor On-line */}
        <section className="b360-supervisor">
          <div className="b360-eyebrow">COPILOTO COMERCIAL</div>
          <h2>O que vamos conquistar hoje?</h2>
          <p>
            Veja as ações prioritárias do pipeline e as recomendações do copiloto no contexto
            de cada conta.
          </p>
          <button
            className="b360-aurora b360-small"
            type="button"
            onClick={() =>
              handleOpenModal(
                'Ver ações prioritárias',
                'A fila priorizada mostra a próxima ação de cada negociação, com aprovação humana para ações de alto impacto.',
              )
            }
          >
            <span className="b360-aurora-inner">Ver ações prioritárias →</span>
          </button>
        </section>

        {/* Métricas Operacionais */}
        <div className="b360-metrics">
          <div className="b360-metric">
            <small>Missões · simulação</small>
            <strong>
              <B360CountUp to={128} />
            </strong>
            <span>● Operação contínua</span>
          </div>
          <div className="b360-metric">
            <small>Agentes · catálogo público</small>
            <strong>
              <B360CountUp to={20} suffix=" +" />
            </strong>
            <span>● Copiloto Supervisor</span>
          </div>
          <div className="b360-metric">
            <small>Oportunidades · simulação</small>
            <strong>
              <B360CountUp to={86} />
            </strong>
            <span>● Cenário ilustrativo</span>
          </div>
        </div>

        {/* Módulos do Sistema */}
        <div className="b360-sectionhead" style={{ margin: '36px 0 20px', textAlign: 'left' }}>
          <div className="b360-eyebrow">EXPLORE A PLATAFORMA</div>
          <h2>Onze módulos integrados</h2>
          <p style={{ margin: 0 }}>
            Clique em qualquer módulo para inspecionar os recursos e capacidades integradas.
          </p>
        </div>

        <div className="b360-modules">
          {COMMAND_MODULES.map((mod) => (
            <button
              key={mod.name}
              type="button"
              className="b360-module"
              onClick={() => handleOpenModal(mod.name, mod.modalDesc)}
            >
              <span className="b360-ico">{mod.ico}</span>
              <b>{mod.name}</b>
              <span>{mod.desc}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
