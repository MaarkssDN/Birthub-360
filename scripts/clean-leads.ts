import { prisma } from '../src/lib/prisma.js';
import { assertProductionGuard } from './lib/prodGuard.js';

async function cleanAllLeads() {
  assertProductionGuard('clean-leads');
  // B-06: deleção global exige opt-in explícito além da guarda de produção.
  if (process.env.CLEAN_LEADS_CONFIRM !== 'delete-all') {
    console.error(
      'Recusado: clean-leads apaga TODOS os leads/contatos/atividades/notas/timeline. ' +
        'Para executar de propósito, defina CLEAN_LEADS_CONFIRM=delete-all.',
    );
    process.exit(1);
  }
  console.log('🧹 Iniciando limpeza completa de leads no banco de dados...');

  const countBefore = await prisma.lead.count();
  console.log(`📊 Leads cadastrados atualmente: ${countBefore}`);

  // Transação única: falha no meio não deixa o banco meio limpo.
  const result = await prisma.$transaction(async (tx) => {
    await tx.timelineEvent.deleteMany({});
    await tx.note.deleteMany({});
    await tx.activity.deleteMany({});
    const leads = await tx.lead.deleteMany({});
    const contacts = await tx.contact.deleteMany({});
    return { leads, contacts };
  });
  console.log(`✅ ${result.leads.count} leads foram permanentemente excluídos do banco de dados.`);
  console.log(`✅ ${result.contacts.count} contatos desvinculados foram limpos.`);

  const countAfter = await prisma.lead.count();
  console.log(`🎉 Limpeza concluída! Leads no banco agora: ${countAfter}`);
  process.exit(0);
}

cleanAllLeads().catch((err) => {
  console.error('❌ Erro durante a limpeza de leads:', err);
  process.exit(1);
});
