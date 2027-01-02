import 'dotenv/config';
import { prisma } from '../src/lib/prisma.js';
import { assertSeedNotProduction } from './lib/prodGuard.js';
import {
  DEMO_SYNTHETIC_MARKER,
  assertDemoOrgIsolated,
  demoLabel,
} from './lib/demoMarker.js';

// A conta de demonstração (video.demo@birthhub360.com.br) é criada pela própria tela de cadastro do
// produto (Better Auth gera o hash de senha correto e o hook em src/lib/auth.ts já cria a
// organização "<nome> - Birth Hub 360 Operações" e promove o usuário a ADMIN). Este script só popula
// dados comerciais fictícios (empresas/contatos/leads/atividades) nessa organização já existente
// — não recria usuário/conta/organização.
const DEMO_EMAIL = 'video.demo@birthhub360.com.br';

async function main() {
  assertSeedNotProduction('seed-video-demo');
  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe(`SELECT set_config('app.bypass_rls', 'on', TRUE);`);

      const user = await tx.user.findUnique({ where: { email: DEMO_EMAIL } });
      if (!user || !user.organizationId) {
        throw new Error(
          `Usuário ${DEMO_EMAIL} não encontrado. Cadastre-o primeiro pela tela "Registrar Novo Acesso" do produto.`,
        );
      }
      const org = { id: user.organizationId };

      // B-06 anti-mistura: este seed popula uma organização já existente.
      // Se ela também abriga outros usuários ou empresas sem marcador demo,
      // não é tenant de demonstração isolado — recusa (fail-closed), salvo
      // confirmação explícita do ID exato da organização.
      const [otherUserCount, nonDemoCompanyCount] = await Promise.all([
        tx.user.count({ where: { organizationId: org.id, id: { not: user.id } } }),
        tx.company.count({
          where: {
            organizationId: org.id,
            NOT: { legalName: { startsWith: DEMO_SYNTHETIC_MARKER } },
          },
        }),
      ]);
      assertDemoOrgIsolated({ organizationId: org.id, otherUserCount, nonDemoCompanyCount });

      // B-06: reset DESLIGADO por padrão. Só com opt-in explícito
      // SEED_VIDEO_DEMO_RESET=true, e mesmo assim escopado SOMENTE a registros
      // marcados como demonstração/sintéticos — nunca apaga a organização
      // inteira (dado real que compartilhe a org é preservado).
      if (process.env.SEED_VIDEO_DEMO_RESET === 'true') {
        console.log('Removendo dados de demonstração anteriores desta organização...');
        // O marcador source='Demonstração' sozinho não prova que o registro
        // é do seed (um registro real pode ter essa origem). O reset só
        // apaga leads/contatos/atividades ligados às empresas sintéticas
        // [DEMO-SYNTHETIC] desta organização — e nada, se não houver nenhuma.
        const syntheticCompanies = await tx.company.findMany({
          where: { organizationId: org.id, legalName: { startsWith: '[DEMO-SYNTHETIC]' } },
          select: { id: true },
        });
        const syntheticCompanyIds = syntheticCompanies.map((c) => c.id);
        await tx.activity.deleteMany({
          where: {
            organizationId: org.id,
            lead: { source: 'Demonstração', companyId: { in: syntheticCompanyIds } },
          },
        });
        await tx.lead.deleteMany({
          where: {
            organizationId: org.id,
            source: 'Demonstração',
            companyId: { in: syntheticCompanyIds },
          },
        });
        await tx.contact.deleteMany({
          where: {
            organizationId: org.id,
            source: 'Demonstração',
            companyId: { in: syntheticCompanyIds },
          },
        });
        await tx.company.deleteMany({
          where: { organizationId: org.id, id: { in: syntheticCompanyIds } },
        });
      } else {
        console.log(
          'Reset desligado (defina SEED_VIDEO_DEMO_RESET=true para remover o demo anterior).',
        );
      }

      const companySeeds = [
        {
          legalName: '[DEMO-SYNTHETIC] Rota Sul Transportes Ltda',
          tradeName: '[DEMO-SYNTHETIC] Rota Sul Transportes',
          segment: 'Transporte Rodoviário de Cargas',
          city: 'Curitiba',
          state: 'PR',
          employeeCount: 210,
        },
        {
          legalName: '[DEMO-SYNTHETIC] Nordeste Cargas Especiais S.A.',
          tradeName: '[DEMO-SYNTHETIC] Nordeste Cargas Especiais',
          segment: 'Logística Refrigerada',
          city: 'Recife',
          state: 'PE',
          employeeCount: 340,
        },
        {
          legalName: '[DEMO-SYNTHETIC] Vetor Log Distribuição Ltda',
          tradeName: '[DEMO-SYNTHETIC] Vetor Log Distribuição',
          segment: 'Distribuição e Armazenagem',
          city: 'Campinas',
          state: 'SP',
          employeeCount: 150,
        },
        {
          legalName: '[DEMO-SYNTHETIC] Malha Central Transportes S.A.',
          tradeName: '[DEMO-SYNTHETIC] Malha Central Transportes',
          segment: 'Transporte Rodoviário de Cargas',
          city: 'Goiânia',
          state: 'GO',
          employeeCount: 480,
        },
        {
          legalName: '[DEMO-SYNTHETIC] Cerrado Frotas & Cargas Ltda',
          tradeName: '[DEMO-SYNTHETIC] Cerrado Frotas & Cargas',
          segment: 'Gestão de Frotas',
          city: 'Uberlândia',
          state: 'MG',
          employeeCount: 95,
        },
        {
          legalName: '[DEMO-SYNTHETIC] Litoral Express Logística Ltda',
          tradeName: '[DEMO-SYNTHETIC] Litoral Express Logística',
          segment: 'Logística Portuária',
          city: 'Santos',
          state: 'SP',
          employeeCount: 260,
        },
      ];

      const companies = [];
      for (const c of companySeeds) {
        const company = await tx.company.create({
          data: { ...c, status: 'Ativo', organizationId: org.id, owner: user.name },
        });
        companies.push(company);
      }
      console.log(`${companies.length} empresas de demonstração criadas.`);

      const contactRoles = [
        'Diretor de Operações',
        'Gerente de Risco e Sinistros',
        'Head de Logística',
        'Coordenador de Frota',
      ];
      const contacts = [];
      for (let i = 0; i < companies.length; i++) {
        const contact = await tx.contact.create({
          data: {
            name: demoLabel(`Contato Demonstração ${i + 1}`),
            role: contactRoles[i % contactRoles.length],
            status: 'Ativo',
            companyId: companies[i].id,
            organizationId: org.id,
            source: 'Demonstração',
          },
        });
        contacts.push(contact);
      }

      const leadStages: { status: any; temperature: any; score: number; title: string }[] = [
        {
          status: 'Lead_Recebido',
          temperature: 'Frio',
          score: 35,
          title: 'Gestão de risco de carga — diagnóstico inicial',
        },
        {
          status: 'Cadencia_Iniciada',
          temperature: 'Morno',
          score: 48,
          title: 'Monitoramento de frota — cadência ativa',
        },
        {
          status: 'Qualificacao_SDR',
          temperature: 'Morno',
          score: 60,
          title: 'Redução de sinistros — em qualificação',
        },
        {
          status: 'Reuniao_Agendada',
          temperature: 'Quente',
          score: 78,
          title: 'Piloto de rastreamento — reunião marcada',
        },
        {
          status: 'Convertido_em_Oportunidade',
          temperature: 'Quente',
          score: 85,
          title: 'Revenue OS — oportunidade aberta',
        },
        {
          status: 'Proposta_Enviada',
          temperature: 'Quente',
          score: 90,
          title: 'Contrato anual — proposta enviada',
        },
      ];

      const now = new Date();
      const leads = [];
      for (let i = 0; i < companies.length; i++) {
        const stage = leadStages[i % leadStages.length];
        const lead = await tx.lead.create({
          data: {
            status: stage.status,
            funnel: 'Lead',
            temperature: stage.temperature,
            score: stage.score,
            title: demoLabel(stage.title),
            owner: user.name,
            source: 'Demonstração',
            channel: 'Prospecção Ativa',
            nextAction: new Date(now.getTime() + (i - 2) * 24 * 60 * 60 * 1000),
            companyId: companies[i].id,
            contactId: contacts[i].id,
            organizationId: org.id,
          },
        });
        leads.push(lead);
      }
      console.log(`${leads.length} leads de demonstração criados, distribuídos no funil.`);

      const activityPlan: { type: any; time: string; leadIdx: number }[] = [
        { type: 'Ligacao', time: '09:30', leadIdx: 0 },
        { type: 'Reuniao', time: '11:00', leadIdx: 3 },
        { type: 'Follow_up', time: '14:00', leadIdx: 2 },
        { type: 'WhatsApp', time: '16:30', leadIdx: 5 },
      ];
      for (const a of activityPlan) {
        await tx.activity.create({
          data: {
            type: a.type,
            owner: user.name,
            date: now,
            time: a.time,
            status: 'Pendente',
            leadId: leads[a.leadIdx].id,
            organizationId: org.id,
          },
        });
      }
      console.log(`${activityPlan.length} atividades de hoje criadas para a agenda.`);
      console.log('Seed de demonstração para vídeo concluído.');
    },
    { timeout: 30000 },
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
